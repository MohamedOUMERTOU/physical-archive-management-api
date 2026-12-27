// Creates an EMPTY cabinet for a new installation: the cabinet and its 3 users, nothing else
// (no company, levels, rooms, boxes, document types or classification plan: the cabinet's admin sets those up).
//
//   npm run cabinet:init -- --name "Cabinet Exemple" --slug exemple --domain exemple.ma [--password "…"] [--api http://localhost:3000]
//
// Users created: admin@<domain> (administrateur), archiviste@<domain> (archiviste), lecteur@<domain> (lecteur).
// Without --password, one strong password is generated and printed once: give it to the client and have them change it.
import { randomBytes } from "node:crypto";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const API = args.api ?? process.env.API_URL ?? "http://localhost:3000";
const { name, slug, domain } = args;
if (!name || !slug || !domain) {
  console.error('Usage: npm run cabinet:init -- --name "Cabinet Exemple" --slug exemple --domain exemple.ma [--password "…"]');
  process.exit(1);
}
if (!/^[a-z0-9-]+$/.test(slug)) { console.error("--slug: lowercase letters, digits and dashes only"); process.exit(1); }
const password = args.password ?? randomBytes(9).toString("base64url") + "-A1";
if (password.length < 10) { console.error("--password: at least 10 characters"); process.exit(1); }

async function call(method, path, body, token) {
  const r = await fetch(API + path, {
    method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(data?.message ?? data)}`);
  return data;
}

const users = [
  { email: `admin@${domain}`, fullName: "Administrateur", role: "admin" },
  { email: `archiviste@${domain}`, fullName: "Archiviste", role: "archivist" },
  { email: `lecteur@${domain}`, fullName: "Lecteur", role: "viewer" },
];
try {
  await call("POST", "/setup", { name, slug, adminEmail: users[0].email, adminName: users[0].fullName, adminPassword: password });
  const { accessToken } = await call("POST", "/auth/login", { tenantSlug: slug, email: users[0].email, password });
  for (const u of users.slice(1)) await call("POST", "/users", { ...u, password }, accessToken);
} catch (e) {
  console.error("Échec :", e.message);
  process.exit(1);
}
console.log(`\nCabinet créé : ${name}  (identifiant de connexion : ${slug})`);
console.log("Aucune société, aucun niveau, aucune salle, aucune boîte, aucun type de dossier.\n");
for (const u of users) console.log(`  ${u.role.padEnd(9)}  ${u.email}`);
console.log(`\n  Mot de passe des trois comptes : ${password}`);
console.log("  À changer après la première connexion.\n");
