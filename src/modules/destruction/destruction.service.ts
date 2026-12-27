import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, desc, eq, inArray, lte, ne, notInArray, SQL } from "drizzle-orm";
import { DB, Db, Tx } from "../../database/database.module";
import { destructionBatches, destructionItems, documents, documentTypes, nodes, organisations, retentionRules, users } from "../../database/schema";
import { RequestContext } from "../../common/http/request-context.decorator";
import { HistoryService } from "../history/history.service";
import { TenancyService } from "../tenancy/tenancy.service";
import { ClientApprovalDto, ExcludeItemDto, ExecuteBatchDto, ListBatchesQuery, ProposeBatchDto } from "./destruction.dto";

type Batch = typeof destructionBatches.$inferSelect;
type Status = Batch["status"];
const OPEN: Status[] = ["proposed", "approved_internal", "approved_client"];

/**
 * End of retention. Nothing is destroyed without two approvals:
 *   proposed ──approve (firm)──▶ approved_internal ──client agrees──▶ approved_client ──execute (PV)──▶ executed
 * Frozen folders (legal hold), folders on loan, folders already in an open batch and folders whose type
 * is kept forever are never proposed. At execution every folder must still be in place and unfrozen.
 */
@Injectable()
export class DestructionService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly tenancy: TenancyService,
    private readonly history: HistoryService,
  ) {}

  async propose(ctx: RequestContext, dto: ProposeBatchDto) {
    const org = await this.tenancy.getOrganisation(ctx, dto.organisationId);
    await this.tenancy.assertOrganisationAccess(ctx, org.id, "manage");
    const dueBefore = dto.dueBefore ?? new Date();

    const inOpenBatch = (q: Db | Tx) => q.select({ id: destructionItems.documentId }).from(destructionItems)
      .innerJoin(destructionBatches, eq(destructionBatches.id, destructionItems.batchId))
      .where(and(inArray(destructionBatches.status, OPEN), eq(destructionItems.excluded, false)));

    // Also covers folders created before their type's rule became keep_forever (they still have a date).
    const keptForever = (q: Db | Tx) => q.select({ id: retentionRules.documentTypeId }).from(retentionRules)
      .where(and(eq(retentionRules.tenantId, ctx.tenantId), eq(retentionRules.finalAction, "keep_forever")));

    return this.db.transaction(async (tx) => {
      // Lock the organisation: two proposals made at the same moment cannot list the same folder twice.
      await tx.select({ id: organisations.id }).from(organisations).where(eq(organisations.id, org.id)).for("update");
      const due = await tx.select({ id: documents.id, retentionUntil: documents.retentionUntil }).from(documents).where(and(
        eq(documents.tenantId, ctx.tenantId), eq(documents.organisationId, org.id),
        eq(documents.status, "in_place"), eq(documents.legalHold, false),
        lte(documents.retentionUntil, dueBefore),
        notInArray(documents.id, inOpenBatch(tx)),
        notInArray(documents.documentTypeId, keptForever(tx)),
      ));
      if (!due.length) throw new BadRequestException("No folder has reached the end of its retention period");

      const [batch] = await tx.insert(destructionBatches)
        .values({ tenantId: ctx.tenantId, organisationId: org.id, proposedBy: ctx.userId, note: dto.note })
        .returning();
      await tx.insert(destructionItems).values(due.map((d) => ({
        tenantId: ctx.tenantId, batchId: batch.id, documentId: d.id, retentionUntilSnapshot: d.retentionUntil,
      })));
      for (const d of due) await this.history.record(tx, ctx, { documentId: d.id, action: "destruction_proposed", details: { batchId: batch.id } });
      return { ...batch, folders: due.length };
    });
  }

  async list(ctx: RequestContext, q: ListBatchesQuery) {
    const where: SQL[] = [eq(destructionBatches.tenantId, ctx.tenantId)];
    if (q.organisationId) where.push(eq(destructionBatches.organisationId, q.organisationId));
    if (q.status) where.push(eq(destructionBatches.status, q.status));
    const allowed = await this.tenancy.accessibleOrganisationIds(ctx);
    if (allowed) {
      if (!allowed.length) return [];
      where.push(inArray(destructionBatches.organisationId, allowed));
    }
    return this.db.select().from(destructionBatches).where(and(...where)).orderBy(desc(destructionBatches.proposedAt));
  }

  /** The batch with each folder: this is what goes into the procès-verbal. */
  async getOne(ctx: RequestContext, id: string) {
    const batch = await this.load(ctx, id, "read");
    const items = await this.db.select({
      itemId: destructionItems.id, documentId: documents.id, cote: documents.cote, title: documents.title,
      retentionUntil: destructionItems.retentionUntilSnapshot, excluded: destructionItems.excluded,
      exclusionReason: destructionItems.exclusionReason, status: documents.status,
      // For the printed bordereau / procès-verbal: series, type, date and box of each folder.
      series: documents.series, number: documents.number, documentDate: documents.documentDate,
      documentType: documentTypes.name, boxCote: nodes.cote,
    }).from(destructionItems)
      .innerJoin(documents, eq(documents.id, destructionItems.documentId))
      .innerJoin(documentTypes, eq(documentTypes.id, documents.documentTypeId))
      .innerJoin(nodes, eq(nodes.id, documents.nodeId))
      .where(eq(destructionItems.batchId, id))
      .orderBy(documents.cote);
    // Names, not ids, so the printed documents say who proposed, approved and executed.
    const ids = [batch.proposedBy, batch.approvedBy, batch.executedBy].filter((x): x is string => !!x);
    const people = ids.length ? await this.db.select({ id: users.id, fullName: users.fullName }).from(users).where(inArray(users.id, ids)) : [];
    const nameOf = (uid: string | null) => people.find((p) => p.id === uid)?.fullName ?? null;
    const [org] = await this.db.select({ name: organisations.name }).from(organisations).where(eq(organisations.id, batch.organisationId));
    return {
      ...batch, organisationName: org?.name ?? null,
      proposedByName: nameOf(batch.proposedBy), approvedByName: nameOf(batch.approvedBy), executedByName: nameOf(batch.executedBy),
      items,
    };
  }

  /** Take a folder out of the batch before it is executed (the client wants to keep it, a dispute started...). */
  async exclude(ctx: RequestContext, id: string, itemId: string, dto: ExcludeItemDto) {
    await this.load(ctx, id, "manage");
    return this.db.transaction(async (tx) => {
      // Locked: a folder cannot be excluded while the batch is being executed.
      const [batch] = await tx.select().from(destructionBatches).where(eq(destructionBatches.id, id)).for("update");
      if (!OPEN.includes(batch.status)) throw new BadRequestException(`Batch is ${batch.status}`);
      const [item] = await tx.update(destructionItems).set({ excluded: true, exclusionReason: dto.reason })
        .where(and(eq(destructionItems.batchId, id), eq(destructionItems.id, itemId))).returning();
      if (!item) throw new NotFoundException("Item not found in this batch");
      return item;
    });
  }

  approveInternal(ctx: RequestContext, id: string) {
    return this.transition(ctx, id, "proposed", async (tx, batch) => {
      await this.recordForItems(tx, ctx, batch.id, "destruction_approved", { step: "internal" });
      return { status: "approved_internal", approvedBy: ctx.userId, approvedAt: new Date() };
    });
  }

  approveClient(ctx: RequestContext, id: string, dto: ClientApprovalDto) {
    return this.transition(ctx, id, "approved_internal", async (tx, batch) => {
      await this.recordForItems(tx, ctx, batch.id, "destruction_approved", { step: "client", approver: dto.approverName });
      return { status: "approved_client", clientApproverName: dto.approverName, clientApprovedAt: new Date() };
    });
  }

  /** Physical destruction done: folders become "destroyed" but stay in the database with their history. */
  execute(ctx: RequestContext, id: string, dto: ExecuteBatchDto) {
    return this.transition(ctx, id, "approved_client", async (tx, batch) => {
      const docIds = await this.activeItemDocIds(tx, batch.id);
      if (!docIds.length) throw new BadRequestException("Every folder was excluded: cancel the batch instead");
      // Lock the folders: no loan or freeze can start while they are being destroyed.
      await tx.select({ id: documents.id }).from(documents).where(inArray(documents.id, docIds)).for("update");
      const blocked = await tx.select({ cote: documents.cote }).from(documents)
        .where(and(inArray(documents.id, docIds), eq(documents.legalHold, true)));
      if (blocked.length) throw new BadRequestException(`Frozen since proposal, exclude them first: ${blocked.map((b) => b.cote).join(", ")}`);
      // A folder lent, lost, damaged or restituted since the proposal is not on hand: it cannot be destroyed now.
      const away = await tx.select({ cote: documents.cote, status: documents.status }).from(documents)
        .where(and(inArray(documents.id, docIds), ne(documents.status, "in_place")));
      if (away.length) {
        throw new BadRequestException(`Not in place, bring them back or exclude them first: ${away.map((d) => `${d.cote} (${d.status})`).join(", ")}`);
      }
      await tx.update(documents).set({ status: "destroyed" }).where(inArray(documents.id, docIds));
      await this.recordForItems(tx, ctx, batch.id, "destroyed", { pvNumber: dto.pvNumber, method: dto.method });
      return { status: "executed", executedBy: ctx.userId, executedAt: new Date(), ...dto };
    });
  }

  cancel(ctx: RequestContext, id: string) {
    return this.transition(ctx, id, OPEN, async () => ({ status: "cancelled" }));
  }

  // ---------- helpers ----------

  private async transition(
    ctx: RequestContext, id: string, from: Status | Status[],
    step: (tx: Tx, batch: Batch) => Promise<Partial<typeof destructionBatches.$inferInsert>>,
  ) {
    await this.load(ctx, id, "manage");
    const allowed = ([] as Status[]).concat(from);
    return this.db.transaction(async (tx) => {
      // Locked re-read: of two clicks at the same moment, the second waits here and then sees the new status.
      const [batch] = await tx.select().from(destructionBatches).where(eq(destructionBatches.id, id)).for("update");
      if (!allowed.includes(batch.status)) throw new BadRequestException(`Batch is ${batch.status}; expected ${allowed.join(" or ")}`);
      const changes = await step(tx, batch);
      const [updated] = await tx.update(destructionBatches).set(changes).where(eq(destructionBatches.id, id)).returning();
      return updated;
    });
  }

  private async load(ctx: RequestContext, id: string, needed: "read" | "manage") {
    const [batch] = await this.db.select().from(destructionBatches)
      .where(and(eq(destructionBatches.tenantId, ctx.tenantId), eq(destructionBatches.id, id)));
    if (!batch) throw new NotFoundException("Destruction batch not found");
    await this.tenancy.assertOrganisationAccess(ctx, batch.organisationId, needed);
    return batch;
  }

  private async activeItemDocIds(tx: Tx, batchId: string) {
    const rows = await tx.select({ id: destructionItems.documentId }).from(destructionItems)
      .where(and(eq(destructionItems.batchId, batchId), eq(destructionItems.excluded, false)));
    return rows.map((r) => r.id);
  }

  private async recordForItems(tx: Tx, ctx: RequestContext, batchId: string, action: "destruction_approved" | "destroyed", details: Record<string, unknown>) {
    for (const documentId of await this.activeItemDocIds(tx, batchId)) {
      await this.history.record(tx, ctx, { documentId, action, details: { batchId, ...details } });
    }
  }
}
