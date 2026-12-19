import { Global, Module } from "@nestjs/common";
import { drizzle, NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "../config/env";
import * as schema from "./schema";

/** Injection token for the Drizzle client: `@Inject(DB) private db: Db` */
export const DB = Symbol("DB");
export type Db = NodePgDatabase<typeof schema>;
/** A transaction handle, same API as Db. Services pass it around so several writes commit together. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

@Global()
@Module({
  providers: [{ provide: DB, useFactory: (): Db => drizzle(new Pool({ connectionString: env.DATABASE_URL }), { schema }) }],
  exports: [DB],
})
export class DatabaseModule {}
