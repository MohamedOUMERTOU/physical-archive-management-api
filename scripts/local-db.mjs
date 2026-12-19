// A local PostgreSQL for development, without Docker or an installed server.
// Data lives in .data/pg (kept between runs, ignored by git). Stop with Ctrl+C.
//   npm run db:local          → postgres://postgres:postgres@localhost:45432/archives
// Port 45432 avoids 5432 (often taken by an installed PostgreSQL) and the port ranges Windows reserves for Hyper-V.
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, resolve } from "path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = resolve(root, process.env.LOCAL_DB_DIR ?? ".data/pg");
const port = Number(process.env.LOCAL_DB_PORT ?? 45432);

const pg = new EmbeddedPostgres({ databaseDir: dir, user: "postgres", password: "postgres", port, persistent: true });
const fresh = !existsSync(dir);
if (fresh) await pg.initialise();
await pg.start();
if (fresh) await pg.createDatabase("archives");
console.log(`PostgreSQL ready: postgres://postgres:postgres@localhost:${port}/archives  (data in ${dir})`);
if (fresh) console.log("New empty database: run `npm run db:migrate` once.");

const stop = async () => { await pg.stop(); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => {}, 1 << 30);
