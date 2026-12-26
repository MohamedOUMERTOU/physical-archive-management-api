// End-to-end test of every module against a running API.
// Usage: node scripts/scenario.mjs [baseUrl]
const BASE = process.argv[2] ?? "http://localhost:3000";
let token = null;
let failures = 0;
let total = 0;

async function call(method, path, body, expect = [200, 201], as = token) {
  const r = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", ...(as ? { authorization: `Bearer ${as}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => null);
  const ok = [].concat(expect).includes(r.status);
  total++;
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FAIL"} ${r.status} ${method} ${path}${ok ? "" : "  → " + JSON.stringify(data)}`);
  return data;
}
/** Sends the same request twice at the same moment: exactly one must succeed (a double click). */
async function race(label, method, path, body, as = token) {
  const send = () => fetch(BASE + path, {
    method, headers: { "content-type": "application/json", authorization: `Bearer ${as}` },
    body: body ? JSON.stringify(body) : undefined,
  }).then((r) => r.status);
  const codes = await Promise.all([send(), send()]);
  const wins = codes.filter((c) => c < 300).length;
  check(`${label}: one of two simultaneous calls wins (${codes.join(", ")})`, wins === 1 && codes.some((c) => c === 400));
}
const section = (t) => console.log(`\n── ${t}`);
const note = (...a) => console.log("     ", ...a);
const check = (label, cond) => { total++; if (!cond) failures++; console.log(`${cond ? "OK  " : "FAIL"} ${label}`); };

const slug = "cabinet-" + Date.now();
const PW = "Archives-2026!";

section("Tenancy and auth");
await call("POST", "/setup", { name: "Cabinet Test", slug, adminEmail: "admin@test.ma", adminName: "Y. Idrissi", adminPassword: PW });
await call("GET", "/organisations", null, 401, null);
await call("POST", "/auth/login", { tenantSlug: slug, email: "admin@test.ma", password: "wrong-password" }, 401, null);
token = (await call("POST", "/auth/login", { tenantSlug: slug, email: "admin@test.ma", password: PW }, 201, null)).accessToken;
const me = await call("GET", "/auth/me");
check("/auth/me names the cabinet", me.tenantName === "Cabinet Test" && me.tenantSlug === slug);
const nova = await call("POST", "/organisations", { name: "Nova" });
const gx = await call("POST", "/organisations", { name: "GX" });
const archivist = await call("POST", "/users", { email: "archiviste@test.ma", fullName: "S. Alaoui", role: "archivist", password: PW });
await call("POST", "/users", { email: "lecteur@test.ma", fullName: "K. Tazi", role: "viewer", password: PW });
await call("POST", "/access", { userId: archivist.id, organisationId: gx.id, level: "manage" });
const arch = (await call("POST", "/auth/login", { tenantSlug: slug, email: "archiviste@test.ma", password: PW }, 201, null)).accessToken;
const viewer = (await call("POST", "/auth/login", { tenantSlug: slug, email: "lecteur@test.ma", password: PW }, 201, null)).accessToken;
const orgsSeenByArchivist = await call("GET", "/organisations", null, 200, arch);
check("archivist only sees GX", orgsSeenByArchivist.length === 1 && orgsSeenByArchivist[0].name === "GX");

section("Physical tree");
const room = await call("POST", "/level-types", { name: "Salle", depth: 0 });
const shelfL = await call("POST", "/level-types", { name: "Étagère", depth: 1 });
const boxL = await call("POST", "/level-types", { name: "Boîte", depth: 2, canHoldDocuments: true });
await call("POST", "/level-types", { name: "X", depth: 9 }, 403, arch);
const s1 = await call("POST", "/nodes", { levelTypeId: room.id, cote: "S1" });
const e05 = await call("POST", "/nodes", { parentId: s1.id, levelTypeId: shelfL.id, cote: "S1-E05", capacity: 3 });
const e06 = await call("POST", "/nodes", { parentId: s1.id, levelTypeId: shelfL.id, cote: "S1-E06", capacity: 1 });
const b03 = await call("POST", "/nodes", { parentId: e05.id, levelTypeId: boxL.id, organisationId: nova.id, cote: "S1-E05-B03", withQr: true });
const b04 = await call("POST", "/nodes", { parentId: e05.id, levelTypeId: boxL.id, organisationId: nova.id, cote: "S1-E05-B04", withQr: true });
const g01 = await call("POST", "/nodes", { parentId: e05.id, levelTypeId: boxL.id, organisationId: gx.id, cote: "S1-E05-G01", withQr: true });
await call("POST", "/nodes", { parentId: e05.id, levelTypeId: boxL.id, cote: "S1-E05-B99" }, 400);
await call("POST", "/nodes", { levelTypeId: room.id, cote: "NOPE" }, 403, viewer);
// The archivist only has access to GX: a box for Nova is refused as if Nova did not exist.
await call("POST", "/nodes", { parentId: e06.id, levelTypeId: boxL.id, organisationId: nova.id, cote: "S1-E06-NOVA", withQr: true }, 404, arch);
const bo = await call("POST", "/nodes", { levelTypeId: room.id, kind: "transit", cote: "BUREAU-ORDRE" });

// Levels go from the biggest to the smallest, and a box only holds folders.
await call("POST", "/nodes", { levelTypeId: boxL.id, organisationId: nova.id, cote: "TOP-BOX" }, 400);
await call("POST", "/nodes", { parentId: b03.id, levelTypeId: shelfL.id, cote: "IN-BOX" }, 400);
await call("POST", "/nodes", { parentId: e05.id, levelTypeId: room.id, cote: "ROOM-IN-SHELF" }, 400);
await call("POST", "/nodes", { parentId: bo.id, levelTypeId: shelfL.id, cote: "IN-BO" }, 400);
// Fixing a place: label and capacity (admin for a shared place, never below what it holds).
const relabeled = await call("PATCH", `/nodes/${e06.id}`, { label: "Étagère 6" });
check("shelf relabeled", relabeled.label === "Étagère 6");
await call("PATCH", `/nodes/${e06.id}`, { label: "x" }, 403, arch);
await call("PATCH", `/nodes/${e05.id}`, { capacity: 2 }, 400);
// Room plan: a shelf standing in a room gets a wall, an order and a slide; null puts it back to automatic.
const placed = await call("PATCH", `/nodes/${e06.id}`, { layout: { face: "f2", order: 1, offset: -40 } });
check("shelf placed on the plan", placed.layout?.face === "f2" && placed.layout.offset === -40);
const inTree = (await call("GET", "/nodes/tree")).find((r) => r.id === s1.id).children.find((c) => c.id === e06.id);
check("plan returned by the tree", inTree.layout?.order === 1);
await call("PATCH", `/nodes/${e06.id}`, { layout: { face: "f9", order: 1 } }, 400);
await call("PATCH", `/nodes/${e06.id}`, { layout: { face: "f1", order: 1, offset: 300 } }, 400);
await call("PATCH", `/nodes/${s1.id}`, { layout: { face: "f1", order: 1 } }, 400);   // a room is not on a plan
await call("PATCH", `/nodes/${e06.id}`, { layout: { face: "f1", order: 2 } }, 403, arch);
const unplaced = await call("PATCH", `/nodes/${e06.id}`, { layout: null });
check("plan cleared", unplaced.layout === null);
await call("PATCH", `/level-types/${shelfL.id}`, { name: "Rayonnage" });
check("level renamed", (await call("GET", "/level-types")).some((l) => l.name === "Rayonnage"));
await call("PATCH", `/level-types/${shelfL.id}`, { name: "Étagère" });
// Insert "Rayon" between Étagère and Boîte: the box level moves down one step, existing places stay valid.
const rayon = await call("POST", "/level-types", { name: "Rayon", beforeLevelId: boxL.id });
const levelsNow = await call("GET", "/level-types");
check("Rayon inserted above Boîte", levelsNow.map((l) => l.name).join(" > ") === "Salle > Étagère > Rayon > Boîte" && rayon.depth === 2);
const tmpRayon = await call("POST", "/nodes", { parentId: e06.id, levelTypeId: rayon.id, cote: "S1-E06-R1" });
await call("POST", "/nodes", { parentId: tmpRayon.id, levelTypeId: shelfL.id, cote: "BAD" }, 400);
await call("DELETE", `/level-types/${rayon.id}`, null, 400); // still used by S1-E06-R1
await call("DELETE", `/nodes/${tmpRayon.id}`);
await call("DELETE", `/level-types/${rayon.id}`, null, 403, arch);
await call("DELETE", `/level-types/${rayon.id}`);
check("unused level deleted", (await call("GET", "/level-types")).map((l) => l.name).join(" > ") === "Salle > Étagère > Boîte");
// Deleting a place: only when empty and without history.
const tmp1 = await call("POST", "/nodes", { parentId: s1.id, levelTypeId: shelfL.id, cote: "S1-TMP1" });
const tmp2 = await call("POST", "/nodes", { parentId: s1.id, levelTypeId: shelfL.id, cote: "S1-TMP2" });
const tmpBox = await call("POST", "/nodes", { parentId: tmp1.id, levelTypeId: boxL.id, organisationId: nova.id, cote: "S1-TMP1-B01" });
await call("DELETE", `/nodes/${tmp1.id}`, null, 400);
await call("POST", `/nodes/${tmpBox.id}/move`, { toParentId: tmp2.id });
const keptByHistory = await call("DELETE", `/nodes/${tmpBox.id}`, null, 400);
check("a place with history is kept", /history/.test(keptByHistory?.message ?? ""));
await call("DELETE", `/nodes/${e05.id}`, null, 400);
const tmp3 = await call("POST", "/nodes", { parentId: s1.id, levelTypeId: shelfL.id, cote: "S1-TMP3" });
await call("DELETE", `/nodes/${tmp3.id}`, null, 403, arch);
await call("DELETE", `/nodes/${tmp3.id}`);
check("empty new shelf deleted", !(await call("GET", "/nodes/tree"))[0].children.some((n) => n.cote === "S1-TMP3"));
const tree = await call("GET", "/nodes/tree");
check("tree has 2 roots (S1, bureau d'ordre)", tree.length === 2);

section("Document types and classification");
const inscription = await call("POST", "/document-types", {
  name: "Inscription",
  fields: [
    { key: "nom_eleve", label: "Nom de l'élève", dataType: "text", required: true },
    { key: "classe", label: "Classe", dataType: "select", required: true, options: ["1re bac", "2e bac"] },
  ],
  requiredPieces: [{ label: "Acte de naissance" }, { label: "Bulletin" }, { label: "Diplôme du collège", mandatory: false }],
  retention: { keepYears: 10, finalAction: "review" },
});
const facture = await call("POST", "/document-types", {
  name: "Facture",
  fields: [{ key: "montant", label: "Montant", dataType: "number", required: true }],
  retention: { keepYears: 1, finalAction: "destroy" },
});
await call("GET", `/document-types/${inscription.id}`);
const novaRoot = await call("POST", "/classification", { organisationId: nova.id, code: "NV", label: "Nova" });
const novaIns = await call("POST", "/classification", { organisationId: nova.id, parentId: novaRoot.id, code: "NV.INS", label: "Inscriptions" });
const gxRoot = await call("POST", "/classification", { organisationId: gx.id, code: "GX", label: "GX" });
await call("POST", "/classification", { organisationId: nova.id, code: "NV2", label: "x" }, 404, arch);
const plan = await call("GET", `/classification?organisationId=${nova.id}`);
check("Nova plan: 1 root with 1 child", plan.length === 1 && plan[0].children.length === 1);

section("Folders");
const base = { organisationId: nova.id, nodeId: b03.id, documentTypeId: inscription.id };
await call("POST", "/documents", { ...base, cote: "INS-151", metadata: { nom_eleve: "T", classe: "3e" } }, 400);
await call("POST", "/documents", { ...base, nodeId: e05.id, cote: "INS-150", metadata: { nom_eleve: "T", classe: "2e bac" } }, 400);
await call("POST", "/documents", { ...base, nodeId: g01.id, cote: "INS-149", metadata: { nom_eleve: "T", classe: "2e bac" } }, 400);
await call("POST", "/documents", { ...base, classificationId: gxRoot.id, cote: "INS-148", metadata: { nom_eleve: "T", classe: "2e bac" } }, 400);
const doc = await call("POST", "/documents", {
  ...base, classificationId: novaIns.id, cote: "INS-152", series: "INS-2025", number: 152, documentDate: "2025-09-02",
  metadata: { nom_eleve: "Salma Bennani", classe: "2e bac" },
});
const doc2 = await call("POST", "/documents", { ...base, cote: "INS-153", series: "INS-2025", number: 153, metadata: { nom_eleve: "Omar", classe: "1re bac" } });
await call("POST", "/documents", { ...base, cote: "INS-152b", series: "INS-2025", number: 152, metadata: { nom_eleve: "X", classe: "1re bac" } }, 409);
await call("GET", `/documents/${doc.id}`, null, 404, arch);
const gxDocs = [];
for (const [i, date] of ["2020-01-10", "2020-03-10", "2021-05-10"].entries()) {
  gxDocs.push(await call("POST", "/documents", {
    organisationId: gx.id, nodeId: g01.id, documentTypeId: facture.id, cote: `GX-F-${i + 1}`, documentDate: date, metadata: { montant: 1000 * (i + 1) },
  }, 201, arch));
}
const listedByArchivist = await call("GET", "/documents", null, 200, arch);
check("archivist only lists GX folders", listedByArchivist.length === 3);

section("Pieces");
let card = await call("GET", `/documents/${doc.id}`);
const piece = (label) => card.pieces.find((p) => p.label === label);
for (const label of ["Acte de naissance", "Bulletin", "Diplôme du collège"]) {
  await call("POST", `/documents/${doc.id}/pieces/${piece(label).id}/receive`, { heldAtNodeId: bo.id });
}
await call("POST", `/documents/${doc.id}/pieces/${piece("Bulletin").id}/receive`, {}, 400);
const pending = await call("GET", "/pieces/pending");
check("3 pieces waiting at the bureau d'ordre", pending.length === 3);
const scan = await call("GET", `/scan/${b03.qrCode}`);
check("scan of B03: 2 folders, 3 pending pieces", scan.folders.length === 2 && scan.pendingPieces.length === 3);
await call("POST", `/documents/${doc.id}/pieces/${piece("Acte de naissance").id}/file`, { scannedQr: b04.qrCode }, 400);
await call("POST", `/documents/${doc.id}/pieces/${piece("Acte de naissance").id}/file`, { scannedQr: b03.qrCode });
const last = await call("POST", `/documents/${doc.id}/pieces/${piece("Bulletin").id}/file`, { scannedQr: b03.qrCode });
check("folder complete once mandatory pieces are filed", last.folderComplete === true);
await call("POST", `/documents/${doc.id}/pieces/${piece("Diplôme du collège").id}/file`, { scannedQr: b03.qrCode });
const w = await call("POST", `/documents/${doc.id}/pieces/${piece("Diplôme du collège").id}/withdraw`, { toName: "Salma Bennani", toRelation: "student" });
check("discharge filed in place of the diploma", w.discharge.isDischarge && w.discharge.status === "filed");
await call("POST", `/documents/${doc.id}/pieces`, { label: "Certificat médical" });

section("Requests");
const copy = await call("POST", "/requests", { type: "copy", documentId: doc.id, reason: "Demande des parents" });
await call("POST", `/requests/${copy.id}/deliver`, null, 400);
await call("POST", `/requests/${copy.id}/approve`);
const copyDone = await call("POST", `/requests/${copy.id}/deliver`);
check("copy closed after delivery", copyDone.status === "closed");

const due = new Date(Date.now() + 7 * 864e5).toISOString();
const loan = await call("POST", "/requests", { type: "loan", documentId: doc2.id, dueAt: due });
await call("POST", "/requests", { type: "original", documentId: doc2.id, visitorName: "X" }, 400);
await call("POST", `/requests/${loan.id}/approve`);
await call("POST", `/requests/${loan.id}/deliver`);
check("folder on loan", (await call("GET", `/documents/${doc2.id}`)).status === "on_loan");
const doc2Card = await call("GET", `/documents/${doc2.id}`);
const lentPiece = doc2Card.pieces.find((p) => p.label === "Bulletin");
await call("POST", `/documents/${doc2.id}/pieces/${lentPiece.id}/receive`, { heldAtNodeId: bo.id });
const fileWhileLent = await call("POST", `/documents/${doc2.id}/pieces/${lentPiece.id}/file`, { scannedQr: b03.qrCode }, 400);
check("no filing into a lent folder", /on_loan/.test(fileWhileLent?.message ?? ""));
await call("POST", `/documents/${doc2.id}/move`, { toNodeId: b04.id }, 400);
await call("POST", "/incidents", { type: "lost", documentId: doc2.id, description: "x" }, 400);
// (no incident on a lent folder: it is with the borrower, the loan follows it)
await call("POST", `/requests/${loan.id}/return`);
check("folder back in place", (await call("GET", `/documents/${doc2.id}`)).status === "in_place");

const consult = await call("POST", "/requests", { type: "original", documentId: doc.id, visitorName: "Karim Bennani", visitorOrganisation: "Tuteur" });
await call("POST", `/requests/${consult.id}/approve`);
await call("POST", `/requests/${consult.id}/deliver`);
const consultEnd = await call("POST", `/requests/${consult.id}/return`);
check("consultation closed with start and end times", consultEnd.status === "closed" && !!consultEnd.consultedFrom && !!consultEnd.consultedUntil);

const transfer = await call("POST", "/requests", { type: "transfer", documentId: doc2.id, targetNodeId: b04.id });
await call("POST", `/requests/${transfer.id}/approve`);
await call("POST", `/requests/${transfer.id}/deliver`);
check("folder transferred to B04", (await call("GET", `/documents/${doc2.id}`)).nodeId === b04.id);

const rejected = await call("POST", "/requests", { type: "copy", documentId: doc.id });
const rj = await call("POST", `/requests/${rejected.id}/reject`, { reason: "Pas de mandat" });
check("rejected request is closed", rj.status === "rejected");
const all = await call("GET", "/requests");
check("5 requests listed", all.length === 5);

// Double clicks: two identical calls at the same moment, only one may change anything.
const twice = await call("POST", "/requests", { type: "copy", documentId: doc.id });
await race("approve a request", "POST", `/requests/${twice.id}/approve`);
await race("deliver a request", "POST", `/requests/${twice.id}/deliver`);
await race("open a loan on the same folder", "POST", "/requests", { type: "loan", documentId: doc.id, dueAt: due });
const openLoans = (await call("GET", `/requests?documentId=${doc.id}&type=loan`)).filter((r) => r.status === "pending");
check("only one loan request is open", openLoans.length === 1);
await call("POST", `/requests/${openLoans[0].id}/cancel`);
const card2 = await call("GET", `/documents/${doc.id}`);
const extra = card2.pieces.find((p) => p.label === "Certificat médical");
await race("receive the same piece", "POST", `/documents/${doc.id}/pieces/${extra.id}/receive`, { heldAtNodeId: bo.id });
await race("freeze a folder", "POST", `/documents/${doc2.id}/legal-hold`, { hold: true, reason: "Litige" });
await call("POST", `/documents/${doc2.id}/legal-hold`, { hold: false });

section("Destruction");
await call("POST", `/documents/${gxDocs[1].id}/legal-hold`, { hold: true }, 400);
await call("POST", `/documents/${gxDocs[1].id}/legal-hold`, { hold: true, reason: "Contrôle fiscal 2026" });
const batch = await call("POST", "/destruction-batches", { organisationId: gx.id }, 201, arch);
check("batch proposes the 2 expired, unfrozen invoices", batch.folders === 2);
await call("POST", "/destruction-batches", { organisationId: gx.id }, 400, arch);
let detail = await call("GET", `/destruction-batches/${batch.id}`);
const third = detail.items.find((i) => i.cote === "GX-F-3");
await call("POST", `/destruction-batches/${batch.id}/items/${third.itemId}/exclude`, { reason: "Le client veut la garder" }, 201, arch);
await call("POST", `/destruction-batches/${batch.id}/execute`, { pvNumber: "PV-2026-001", method: "broyage" }, 400);
await call("POST", `/destruction-batches/${batch.id}/approve`, null, 403, arch);
await race("approve a destruction batch", "POST", `/destruction-batches/${batch.id}/approve`);
await call("POST", `/destruction-batches/${batch.id}/client-approval`, { approverName: "M. Chraibi, DAF de GX" });
// GX-F-1 is lent after the proposal: it is not on hand, so the batch cannot be executed until it comes back.
const lateLoan = await call("POST", "/requests", { type: "loan", documentId: gxDocs[0].id, dueAt: due });
await call("POST", `/requests/${lateLoan.id}/approve`);
await call("POST", `/requests/${lateLoan.id}/deliver`);
await call("POST", `/destruction-batches/${batch.id}/execute`, { pvNumber: "PV-2026-001", method: "broyage" }, 400);
check("folder on loan is not destroyed", (await call("GET", `/documents/${gxDocs[0].id}`)).status === "on_loan");
await call("POST", `/requests/${lateLoan.id}/return`);
const executed = await call("POST", `/destruction-batches/${batch.id}/execute`, { pvNumber: "PV-2026-001", method: "broyage", provider: "DestruPro" });
check("batch executed with PV", executed.status === "executed" && executed.pvNumber === "PV-2026-001");
detail = await call("GET", `/destruction-batches/${batch.id}`);
check("1 folder destroyed, the excluded one kept",
  detail.items.filter((i) => i.status === "destroyed").length === 1 && detail.items.find((i) => i.cote === "GX-F-3").status === "in_place");
// A destroyed folder only keeps its history: nothing else can happen to it.
const gone = gxDocs[0].id;
const moveGone = await call("POST", `/documents/${gone}/move`, { toNodeId: g01.id }, 400);
check("a destroyed folder cannot be moved", /destroyed/.test(moveGone?.message ?? ""));
await call("POST", `/documents/${gone}/pieces`, { label: "Avoir" }, 400);
await call("POST", `/documents/${gone}/legal-hold`, { hold: true, reason: "x" }, 400);
await call("POST", "/incidents", { type: "lost", documentId: gone, description: "x" }, 400);
await call("POST", "/requests", { type: "copy", documentId: gone }, 400);

const register = await call("POST", "/document-types", { name: "Registre", retention: { keepYears: 1, finalAction: "keep_forever" } });
const oldRegister = await call("POST", "/documents", { organisationId: nova.id, nodeId: b04.id, documentTypeId: register.id, cote: "NV-REG-1", documentDate: "2001-01-01" });
check("keep_forever folder has no retention end", oldRegister.retentionUntil === null);
await call("POST", "/destruction-batches", { organisationId: nova.id }, 400);

section("Récolement and incidents");
// The archivist (GX only) cannot check a Nova box, and on a shared shelf only GX boxes count.
await call("POST", "/inventory/box-check", { campaign: "Contrôle GX", boxQr: b03.qrCode, foundCotes: [] }, 404, arch);
const archShelf = await call("POST", "/inventory/shelf-check", { campaign: "Contrôle GX", shelfId: e05.id, scannedBoxQrs: [b03.qrCode, g01.qrCode] }, 201, arch);
check("archivist shelf check: G01 found, Nova boxes neither missing nor shown",
  archShelf.totals.found === 1 && archShelf.totals.missing === 0 && archShelf.outOfScope === 1 &&
  !archShelf.lines.some((l) => l.cote?.startsWith("S1-E05-B")));
const boxCheck = await call("POST", "/inventory/box-check", { campaign: "Récolement 2026", boxQr: b03.qrCode, foundCotes: ["INS-999", "GX-F-3"] });
check("box check: 1 missing, 1 misplaced, 1 unexpected", boxCheck.totals.missing === 1 && boxCheck.totals.misplaced === 1 && boxCheck.totals.unexpected === 1);
check("missing folder flagged", (await call("GET", `/documents/${doc.id}`)).status === "missing");
const again = await call("POST", "/inventory/box-check", { campaign: "Récolement 2026", boxQr: b03.qrCode, foundCotes: ["INS-152"] });
check("found again on second pass", again.totals.found === 1);
check("folder back in place", (await call("GET", `/documents/${doc.id}`)).status === "in_place");

const shelfCheck = await call("POST", "/inventory/shelf-check", { campaign: "Récolement 2026", shelfId: e05.id, scannedBoxQrs: [b03.qrCode, g01.qrCode, "QR-UNKNOWN"] });
check("shelf check: B04 missing, 1 unexpected QR", shelfCheck.totals.missing === 1 && shelfCheck.totals.unexpected === 1);
const openIncidents = await call("GET", "/incidents?status=open");
check("1 open incident (box B04)", openIncidents.length === 1 && openIncidents[0].boxCote === "S1-E05-B04");
await call("GET", `/incidents/${openIncidents[0].id}`, null, 404, arch);
await call("POST", `/incidents/${openIncidents[0].id}/resolve`, { resolution: "x", restored: true }, 404, arch);
await call("POST", `/incidents/${openIncidents[0].id}/notify-client`);
await call("POST", `/incidents/${openIncidents[0].id}/investigate`);
await call("POST", `/incidents/${openIncidents[0].id}/resolve`, { resolution: "Retrouvée sur l'étagère E07", restored: true });
const water = await call("POST", "/incidents", { type: "damaged_water", documentId: doc2.id, description: "Fuite d'eau" });
check("damaged folder flagged", (await call("GET", `/documents/${doc2.id}`)).status === "damaged");
await call("POST", "/incidents", { type: "lost", documentId: doc2.id, description: "Encore" }, 400);
await race("investigate an incident", "POST", `/incidents/${water.id}/investigate`);
await race("notify the client", "POST", `/incidents/${water.id}/notify-client`);
await call("POST", `/incidents/${water.id}/resolve`, { resolution: "Restauré par le prestataire", restored: true });
const report = await call("GET", `/inventory/report?campaign=${encodeURIComponent("Récolement 2026")}`);
note("récolement report totals:", JSON.stringify(report.totals));
const archReport = await call("GET", `/inventory/report?campaign=${encodeURIComponent("Récolement 2026")}`, null, 200, arch);
check("archivist report hides Nova boxes", archReport.lines.length > 0 && !archReport.lines.some((l) => /-B0[34]$/.test(l.place)));

section("Moves and restitution");
await call("POST", `/nodes/${b04.id}/move`, { toParentId: e06.id }, 404, arch);
await call("POST", `/nodes/${e05.id}/move`, { toParentId: bo.id }, 403, arch);
await call("GET", `/nodes/${b03.id}/history`, null, 404, arch);
await call("POST", `/nodes/${b03.id}/move`, { toParentId: e06.id });
await call("POST", `/nodes/${b04.id}/move`, { toParentId: e06.id }, 400);
await call("POST", `/nodes/${e05.id}/move`, { toParentId: g01.id }, 400);
card = await call("GET", `/documents/${doc.id}`);
check("folder followed its box", card.location.map((l) => l.cote).join(" › ") === "S1 › S1-E06 › S1-E05-B03");
await race("open a restitution", "POST", "/requests/restitution", { organisationId: gx.id, reason: "Changement de cabinet" });
const resti = (await call("GET", "/requests?type=restitution")).find((r) => r.organisationId === gx.id);
const restiFull = await call("GET", `/requests/${resti.id}`);
check("restitution lists 1 box and 2 folders",
  restiFull.items.filter((i) => i.nodeId).length === 1 && restiFull.items.filter((i) => i.documentId).length === 2);
// While it is open, nothing new is stored for GX.
await call("POST", "/nodes", { parentId: e05.id, levelTypeId: boxL.id, organisationId: gx.id, cote: "S1-E05-G02" }, 400);
await call("POST", "/documents", { organisationId: gx.id, nodeId: g01.id, documentTypeId: facture.id, cote: "GX-F-9", metadata: { montant: 1 } }, 400);
// GX-F-3 is destroyed after the restitution was asked: it must stay destroyed, not become "restituted".
const late = await call("POST", "/destruction-batches", { organisationId: gx.id });
await call("POST", `/destruction-batches/${late.id}/approve`);
await call("POST", `/destruction-batches/${late.id}/client-approval`, { approverName: "M. Chraibi" });
await call("POST", `/destruction-batches/${late.id}/execute`, { pvNumber: "PV-2026-002", method: "broyage" });
await call("POST", `/requests/${resti.id}/approve`);
await call("POST", `/requests/${resti.id}/deliver`);
const orgs = await call("GET", "/organisations");
check("GX marked as left", orgs.find((o) => o.id === gx.id).status === "left");
check("folder destroyed before the hand-over stays destroyed", (await call("GET", `/documents/${gxDocs[2].id}`)).status === "destroyed");
check("frozen folder handed over", (await call("GET", `/documents/${gxDocs[1].id}`)).status === "restituted");
const handed = (await call("GET", `/requests/${resti.id}`)).items;
check("only what was handed over is marked so",
  handed.find((i) => i.documentId === gxDocs[2].id).handedOverAt === null && !!handed.find((i) => i.documentId === gxDocs[1].id).handedOverAt);
await call("POST", "/nodes", { parentId: e05.id, levelTypeId: boxL.id, organisationId: gx.id, cote: "S1-E05-G03" }, 400);
await call("POST", `/nodes/${g01.id}/move`, { toParentId: e05.id }, 400);
await call("GET", `/nodes/${b03.id}/history`);

section("Editing a document type");
// NV-REG-1 (type Registre, dated 2001, kept forever) is already stored: the edit must update it too.
const regEdit = {
  name: "Registre des inscriptions",
  fields: [{ key: "annee", label: "Année", dataType: "number" }],
  requiredPieces: [{ label: "Registre original" }],
  retention: { keepYears: 5, finalAction: "destroy" },
};
await call("PATCH", `/document-types/${register.id}`, regEdit, 403, arch);
let regType = await call("PATCH", `/document-types/${register.id}`, regEdit, 200);
check("type renamed, with 1 field and 1 piece", regType.name === "Registre des inscriptions" && regType.fields.length === 1 && regType.requiredPieces.length === 1);
let reg = await call("GET", `/documents/${oldRegister.id}`);
check("existing folder gets the new piece as missing", reg.pieces.some((p) => p.label === "Registre original" && p.status === "missing"));
check("existing folder is now incomplete", reg.isComplete === false);
check("retention end recomputed (2001 + 5 years)", reg.retentionUntil?.slice(0, 4) === "2006");
const fieldId = regType.fields[0].id, pieceId = regType.requiredPieces[0].id;
await call("PATCH", `/document-types/${register.id}`, { ...regEdit, fields: [{ id: fieldId, key: "an", label: "Année", dataType: "number" }] }, 400);
await call("PATCH", `/document-types/${register.id}`, { ...regEdit, fields: [{ id: fieldId, key: "annee", label: "Année", dataType: "text" }] }, 400);
const regFieldKept = [{ id: fieldId, key: "annee", label: "Année", dataType: "number" }];
await call("PATCH", `/document-types/${register.id}`, { ...regEdit, fields: regFieldKept, requiredPieces: [] }, 400);
regType = await call("PATCH", `/document-types/${register.id}`, {
  ...regEdit,
  fields: [{ id: fieldId, key: "annee", label: "Année scolaire", dataType: "number", required: true }],
  requiredPieces: [{ id: pieceId, label: "Registre (original)", mandatory: false }],
  retention: { keepYears: 1, finalAction: "keep_forever" },
}, 200);
reg = await call("GET", `/documents/${oldRegister.id}`);
check("renamed piece follows in the folder", reg.pieces.some((p) => p.label === "Registre (original)"));
check("optional piece: folder complete again", reg.isComplete === true);
check("kept forever again: no retention end", reg.retentionUntil === null);

section("Summary of folder INS-152");
card = await call("GET", `/documents/${doc.id}`);
note("location:", card.location.map((l) => l.cote).join(" › "));
note("complete:", card.isComplete, "| retention until:", card.retentionUntil?.slice(0, 10));
note("pieces:", card.pieces.map((p) => `${p.label}=${p.status}`).join(", "));
note("history:", card.history.map((e) => e.action).reverse().join(" → "));

console.log(`\n${total - failures}/${total} checks passed`);
process.exitCode = failures ? 1 : 0;
