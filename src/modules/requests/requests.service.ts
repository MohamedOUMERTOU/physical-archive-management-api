import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, desc, eq, inArray, lt, notInArray, or, SQL } from "drizzle-orm";
import { DB, Db, Tx } from "../../database/database.module";
import { documentRequests, documents, nodes, organisations, requestItems } from "../../database/schema";
import { RequestContext } from "../../common/http/request-context.decorator";
import { DocumentsService } from "../documents/documents.service";
import { HistoryService } from "../history/history.service";
import { LocationsService } from "../locations/locations.service";
import { TenancyService } from "../tenancy/tenancy.service";
import { assertFolderStatus } from "../../common/rules/folder-status";
import { CreateRequestDto, CreateRestitutionDto, ListRequestsQuery, RejectRequestDto } from "./requests.dto";

type Request = typeof documentRequests.$inferSelect;
type Status = Request["status"];
const OPEN: Status[] = ["pending", "approved", "delivered"];

/**
 * Requests on folders. Life cycle:
 *   pending ──approve──▶ approved ──deliver──▶ delivered ──return──▶ returned   (loan, on-site consultation)
 *                                            └─▶ closed                         (copy, transfer, restitution)
 *   pending/approved ──reject / cancel──▶ rejected / cancelled
 */
@Injectable()
export class RequestsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly documents: DocumentsService,
    private readonly locations: LocationsService,
    private readonly tenancy: TenancyService,
    private readonly history: HistoryService,
  ) {}

  // ---------- create ----------

  async create(ctx: RequestContext, dto: CreateRequestDto) {
    const doc = await this.documents.get(ctx, dto.documentId, dto.type === "transfer" ? "write" : "read");
    if (doc.status !== "in_place" && doc.status !== "on_loan") {
      throw new BadRequestException(`Folder is ${doc.status}: no request possible`);
    }
    if (dto.type === "transfer") await this.locations.assertCanHoldFolder(ctx, dto.targetNodeId, doc.organisationId);

    return this.db.transaction(async (tx) => {
      // Lock the folder: two loan requests made at the same moment are checked one after the other.
      const [locked] = await tx.select().from(documents).where(eq(documents.id, doc.id)).for("update");
      if (locked.status !== "in_place" && locked.status !== "on_loan") {
        throw new BadRequestException(`Folder is ${locked.status}: no request possible`);
      }
      if (dto.type === "loan" || dto.type === "original") await this.assertNoOpenUse(tx, ctx, doc.id);
      const [req] = await tx.insert(documentRequests).values({
        tenantId: ctx.tenantId, requestedBy: ctx.userId, type: dto.type, documentId: doc.id, reason: dto.reason,
        dueAt: dto.type === "loan" ? dto.dueAt : null,
        targetNodeId: dto.type === "transfer" ? dto.targetNodeId : null,
        visitorName: dto.type === "original" ? dto.visitorName : null,
        visitorOrganisation: dto.type === "original" ? dto.visitorOrganisation : null,
      }).returning();
      await this.history.record(tx, ctx, { documentId: doc.id, requestId: req.id, action: "request_created", details: { type: dto.type } });
      return req;
    });
  }

  /** Restitution: one request listing every active box and folder of the organisation. */
  async createRestitution(ctx: RequestContext, dto: CreateRestitutionDto) {
    await this.tenancy.getOrganisation(ctx, dto.organisationId);
    await this.tenancy.assertOrganisationAccess(ctx, dto.organisationId, "manage");

    return this.db.transaction(async (tx) => {
      // Lock the organisation: two restitutions started at the same moment cannot both be opened.
      const [org] = await tx.select().from(organisations).where(eq(organisations.id, dto.organisationId)).for("update");
      if (org.status === "left") throw new BadRequestException("This organisation has already left");
      const [open] = await tx.select({ id: documentRequests.id }).from(documentRequests).where(and(
        eq(documentRequests.tenantId, ctx.tenantId), eq(documentRequests.organisationId, org.id),
        eq(documentRequests.type, "restitution"), inArray(documentRequests.status, OPEN),
      ));
      if (open) throw new BadRequestException("A restitution is already open for this organisation");

      const boxes = await tx.select({ id: nodes.id }).from(nodes).where(and(
        eq(nodes.tenantId, ctx.tenantId), eq(nodes.organisationId, org.id), notInArray(nodes.status, ["restituted", "destroyed"]),
      ));
      const folders = await tx.select({ id: documents.id }).from(documents).where(and(
        eq(documents.tenantId, ctx.tenantId), eq(documents.organisationId, org.id),
        notInArray(documents.status, ["destroyed", "restituted"]),
      ));

      const [req] = await tx.insert(documentRequests).values({
        tenantId: ctx.tenantId, requestedBy: ctx.userId, type: "restitution", organisationId: org.id, reason: dto.reason,
      }).returning();
      const items = [
        ...boxes.map((b) => ({ tenantId: ctx.tenantId, requestId: req.id, nodeId: b.id })),
        ...folders.map((f) => ({ tenantId: ctx.tenantId, requestId: req.id, documentId: f.id })),
      ];
      if (items.length) await tx.insert(requestItems).values(items);
      for (const b of boxes) await this.history.record(tx, ctx, { nodeId: b.id, requestId: req.id, action: "request_created", details: { type: "restitution" } });
      return { ...req, boxes: boxes.length, folders: folders.length };
    });
  }

  // ---------- read ----------

  async list(ctx: RequestContext, q: ListRequestsQuery) {
    const where: SQL[] = [eq(documentRequests.tenantId, ctx.tenantId)];
    if (q.status) where.push(eq(documentRequests.status, q.status));
    if (q.type) where.push(eq(documentRequests.type, q.type));
    if (q.documentId) where.push(eq(documentRequests.documentId, q.documentId));
    if (q.overdue) where.push(eq(documentRequests.type, "loan"), eq(documentRequests.status, "delivered"), lt(documentRequests.dueAt, new Date()));
    const allowed = await this.tenancy.accessibleOrganisationIds(ctx);
    if (allowed) {
      if (!allowed.length) return [];
      where.push(or(inArray(documents.organisationId, allowed), inArray(documentRequests.organisationId, allowed))!);
    }
    const rows = await this.db.select({ request: documentRequests, documentCote: documents.cote })
      .from(documentRequests)
      .leftJoin(documents, eq(documents.id, documentRequests.documentId))
      .where(and(...where))
      .orderBy(desc(documentRequests.requestedAt));
    return rows.map((r) => ({ ...r.request, documentCote: r.documentCote }));
  }

  async getOne(ctx: RequestContext, id: string) {
    const req = await this.load(ctx, id, "read");
    const items = await this.db.select().from(requestItems).where(eq(requestItems.requestId, id));
    return { ...req, items };
  }

  // ---------- workflow ----------

  approve(ctx: RequestContext, id: string) {
    return this.transition(ctx, id, ["pending"], async (tx, req) => {
      await this.history.record(tx, ctx, { documentId: req.documentId, requestId: id, action: "request_approved" });
      return { status: "approved" };
    });
  }

  reject(ctx: RequestContext, id: string, dto: RejectRequestDto) {
    return this.transition(ctx, id, ["pending", "approved"], async (tx, req) => {
      await this.history.record(tx, ctx, { documentId: req.documentId, requestId: id, action: "request_rejected", details: { reason: dto.reason } });
      return { status: "rejected", closedAt: new Date(), reason: [req.reason, `Rejet : ${dto.reason}`].filter(Boolean).join(" — ") };
    });
  }

  /** The person who asked can cancel their own request; archivists and admins can cancel any. */
  cancel(ctx: RequestContext, id: string) {
    return this.transition(ctx, id, ["pending", "approved"], async (_tx, req) => {
      if (ctx.role === "viewer" && req.requestedBy !== ctx.userId) throw new ForbiddenException("You can only cancel your own requests");
      return { status: "cancelled", closedAt: new Date() };
    }, "read");
  }

  /** The request is carried out. What happens depends on its type. */
  deliver(ctx: RequestContext, id: string) {
    return this.transition(ctx, id, ["approved"], async (tx, req) => {
      const now = new Date();
      const base = { documentId: req.documentId, requestId: id };
      switch (req.type) {
        case "copy":
          await this.history.record(tx, ctx, { ...base, action: "copied" });
          return { status: "closed", closedAt: now };

        case "original":
          await this.history.record(tx, ctx, { ...base, action: "consulted", details: { visitor: req.visitorName, from: now } });
          return { status: "delivered", consultedFrom: now };

        case "loan": {
          const doc = await this.lockFolder(tx, req.documentId!);
          if (doc.status !== "in_place") throw new BadRequestException(`Folder is ${doc.status}, it cannot be lent`);
          await tx.update(documents).set({ status: "on_loan" }).where(eq(documents.id, doc.id));
          await this.history.record(tx, ctx, { ...base, action: "lent", details: { dueAt: req.dueAt } });
          return { status: "delivered" };
        }

        case "transfer": {
          const doc = await this.lockFolder(tx, req.documentId!);
          assertFolderStatus(doc, ["in_place", "damaged"], "transfer it (it is not in its box)");
          const box = await this.locations.assertCanHoldFolder(ctx, req.targetNodeId!, doc.organisationId);
          await tx.update(documents).set({ nodeId: box.id }).where(eq(documents.id, doc.id));
          await this.history.record(tx, ctx, { ...base, action: "moved", fromNodeId: doc.nodeId, toNodeId: box.id });
          return { status: "closed", closedAt: now };
        }

        case "restitution":
          await this.handOverOrganisation(tx, ctx, req, now);
          return { status: "closed", closedAt: now };

        default:
          throw new BadRequestException(`Requests of type ${req.type} are handled by their own module`);
      }
    });
  }

  /** The loaned folder comes back, or the on-site consultation ends. */
  giveBack(ctx: RequestContext, id: string) {
    return this.transition(ctx, id, ["delivered"], async (tx, req) => {
      const now = new Date();
      if (req.type === "loan") {
        // Only an "on_loan" folder comes back to "in_place" (not one declared lost meanwhile).
        await tx.update(documents).set({ status: "in_place" })
          .where(and(eq(documents.id, req.documentId!), eq(documents.status, "on_loan")));
        await this.history.record(tx, ctx, { documentId: req.documentId, requestId: id, action: "returned" });
        return { status: "returned", closedAt: now };
      }
      if (req.type === "original") {
        await this.history.record(tx, ctx, { documentId: req.documentId, requestId: id, action: "returned", details: { consultationEnd: now } });
        return { status: "closed", closedAt: now, consultedUntil: now };
      }
      throw new BadRequestException(`Nothing to give back for a ${req.type} request`);
    });
  }

  // ---------- helpers ----------

  /** Checks the current status, runs the step, saves the new status: all in one transaction. */
  private async transition(
    ctx: RequestContext, id: string, from: Status[],
    step: (tx: Tx, req: Request) => Promise<Partial<typeof documentRequests.$inferInsert>>,
    needed: "read" | "write" = "write",
  ) {
    await this.load(ctx, id, needed);
    return this.db.transaction(async (tx) => {
      // Locked re-read: of two clicks at the same moment, the second waits here and then sees the new status.
      const [req] = await tx.select().from(documentRequests).where(eq(documentRequests.id, id)).for("update");
      if (!from.includes(req.status)) throw new BadRequestException(`Request is ${req.status}; expected ${from.join(" or ")}`);
      const changes = await step(tx, req);
      const [updated] = await tx.update(documentRequests).set({ ...changes, handledBy: ctx.userId })
        .where(eq(documentRequests.id, id)).returning();
      return updated;
    });
  }

  private async load(ctx: RequestContext, id: string, needed: "read" | "write") {
    const [req] = await this.db.select().from(documentRequests)
      .where(and(eq(documentRequests.tenantId, ctx.tenantId), eq(documentRequests.id, id)));
    if (!req) throw new NotFoundException("Request not found");
    if (req.documentId) await this.documents.get(ctx, req.documentId, needed);
    if (req.organisationId) await this.tenancy.assertOrganisationAccess(ctx, req.organisationId, needed === "write" ? "manage" : "read");
    return req;
  }

  /** A folder can be out (loan) or in consultation for only one request at a time. */
  private async lockFolder(tx: Tx, documentId: string) {
    const [doc] = await tx.select().from(documents).where(eq(documents.id, documentId)).for("update");
    return doc;
  }

  private async assertNoOpenUse(tx: Tx, ctx: RequestContext, documentId: string) {
    const [open] = await tx.select({ id: documentRequests.id, type: documentRequests.type }).from(documentRequests).where(and(
      eq(documentRequests.tenantId, ctx.tenantId), eq(documentRequests.documentId, documentId),
      inArray(documentRequests.type, ["loan", "original"]), inArray(documentRequests.status, OPEN),
    ));
    if (open) throw new BadRequestException(`An open ${open.type} request already exists for this folder`);
  }

  /** Restitution: boxes and folders leave, the organisation is marked as gone. History stays. */
  private async handOverOrganisation(tx: Tx, ctx: RequestContext, req: Request, now: Date) {
    const items = await tx.select().from(requestItems).where(eq(requestItems.requestId, req.id));
    const boxIds = items.flatMap((i) => (i.nodeId ? [i.nodeId] : []));
    const docIds = items.flatMap((i) => (i.documentId ? [i.documentId] : []));
    const onLoan = docIds.length
      ? await tx.select({ cote: documents.cote }).from(documents).where(and(inArray(documents.id, docIds), eq(documents.status, "on_loan")))
      : [];
    if (onLoan.length) throw new BadRequestException(`Folders still on loan: ${onLoan.map((d) => d.cote).join(", ")}`);

    // A folder destroyed (or a box emptied and destroyed) since the request was made keeps that status:
    // only what is still here is handed over, and only those items are marked as handed over.
    const handedBoxes = boxIds.length
      ? await tx.update(nodes).set({ status: "restituted" })
          .where(and(inArray(nodes.id, boxIds), notInArray(nodes.status, ["restituted", "destroyed"])))
          .returning({ id: nodes.id })
      : [];
    const handedDocs = docIds.length
      ? await tx.update(documents).set({ status: "restituted" })
          .where(and(inArray(documents.id, docIds), notInArray(documents.status, ["restituted", "destroyed"])))
          .returning({ id: documents.id })
      : [];
    const handed = [...handedBoxes.map((b) => b.id), ...handedDocs.map((d) => d.id)];
    if (handed.length) {
      await tx.update(requestItems).set({ handedOverAt: now }).where(and(
        eq(requestItems.requestId, req.id),
        or(inArray(requestItems.nodeId, handed), inArray(requestItems.documentId, handed))!,
      ));
    }
    await tx.update(organisations).set({ status: "left", leftAt: now }).where(eq(organisations.id, req.organisationId!));
    for (const { id: nodeId } of handedBoxes) await this.history.record(tx, ctx, { nodeId, requestId: req.id, action: "restituted" });
    for (const { id: documentId } of handedDocs) await this.history.record(tx, ctx, { documentId, requestId: req.id, action: "restituted" });
  }
}

