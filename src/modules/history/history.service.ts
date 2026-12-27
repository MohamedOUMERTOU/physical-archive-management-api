import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq } from "drizzle-orm";
import { DB, Db, Tx } from "../../database/database.module";
import { documentEvents, users } from "../../database/schema";
import { RequestContext } from "../../common/http/request-context.decorator";

type NewEvent = Omit<typeof documentEvents.$inferInsert, "id" | "occurredAt" | "tenantId" | "actorId">;

/** The append-only journal. Other modules call `record` inside their own transaction. */
@Injectable()
export class HistoryService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async record(tx: Tx | Db, ctx: RequestContext | { tenantId: string; userId?: string }, event: NewEvent) {
    await tx.insert(documentEvents).values({ ...event, tenantId: ctx.tenantId, actorId: ctx.userId ?? null });
  }

  /** A folder's events, newest first, each with the name of who did it (for the screen and the printed history). */
  async forDocument(ctx: RequestContext, documentId: string) {
    const rows = await this.db.select({ event: documentEvents, actorName: users.fullName }).from(documentEvents)
      .leftJoin(users, eq(users.id, documentEvents.actorId))
      .where(and(eq(documentEvents.tenantId, ctx.tenantId), eq(documentEvents.documentId, documentId)))
      .orderBy(desc(documentEvents.occurredAt));
    return rows.map((r) => ({ ...r.event, actorName: r.actorName }));
  }

  forNode(ctx: RequestContext, nodeId: string) {
    return this.db.select().from(documentEvents)
      .where(and(eq(documentEvents.tenantId, ctx.tenantId), eq(documentEvents.nodeId, nodeId)))
      .orderBy(desc(documentEvents.occurredAt));
  }
}
