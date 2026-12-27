import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { SQL, and, asc, count, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { DB, Db } from "../../database/database.module";
import { documents, dossierPieces } from "../../database/schema";
import { RequestContext } from "../../common/http/request-context.decorator";
import { ClassificationService } from "../classification/classification.service";
import { DocumentTypesService } from "../document-types/document-types.service";
import { HistoryService } from "../history/history.service";
import { LocationsService } from "../locations/locations.service";
import { TenancyService } from "../tenancy/tenancy.service";
import { CompletenessService } from "./completeness.service";
import { assertFolderNotGone, assertFolderStatus, ON_HAND } from "../../common/rules/folder-status";
import { CreateDocumentDto, LegalHoldDto, ListDocumentsQuery, MoveDocumentDto } from "./documents.dto";

/** Folders (dossiers): the archive unit. Each lives in one box and belongs to one organisation. */
@Injectable()
export class DocumentsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly tenancy: TenancyService,
    private readonly locations: LocationsService,
    private readonly types: DocumentTypesService,
    private readonly history: HistoryService,
    private readonly completeness: CompletenessService,
    private readonly classification: ClassificationService,
  ) {}

  /** Checks box + metadata, computes retention, opens one tracking row per expected piece. */
  async create(ctx: RequestContext, dto: CreateDocumentDto) {
    await this.tenancy.getOrganisation(ctx, dto.organisationId);
    await this.tenancy.assertOrganisationAccess(ctx, dto.organisationId, "write");
    await this.tenancy.assertOrganisationOpen(ctx, dto.organisationId);
    await this.types.get(ctx, dto.documentTypeId);
    const box = await this.locations.assertCanHoldFolder(ctx, dto.nodeId, dto.organisationId);
    if (dto.classificationId) await this.classification.assertBelongsTo(ctx, dto.classificationId, dto.organisationId);
    const metadata = await this.types.validateMetadata(dto.documentTypeId, dto.metadata);
    const retentionUntil = await this.computeRetention(dto.documentTypeId, dto.documentDate);
    const expected = await this.types.requiredPieces(dto.documentTypeId);

    return this.db.transaction(async (tx) => {
      const [doc] = await tx.insert(documents)
        .values({ ...dto, tenantId: ctx.tenantId, nodeId: box.id, metadata, retentionUntil })
        .returning();
      if (expected.length) {
        await tx.insert(dossierPieces).values(expected.map((p) => ({
          tenantId: ctx.tenantId, documentId: doc.id, requiredPieceId: p.id, label: p.label,
        })));
      }
      await this.history.record(tx, ctx, { documentId: doc.id, action: "created", toNodeId: box.id });
      await this.completeness.refresh(tx, doc.id);
      return doc;
    });
  }

  async list(ctx: RequestContext, q: ListDocumentsQuery) {
    const where: SQL[] = [eq(documents.tenantId, ctx.tenantId)];
    const allowed = await this.tenancy.accessibleOrganisationIds(ctx);
    const empty = q.page ? { items: [], total: 0, page: q.page, pageSize: q.pageSize } : [];
    if (allowed) {
      if (!allowed.length) return empty;
      where.push(inArray(documents.organisationId, allowed));
    }
    if (q.organisationId) where.push(eq(documents.organisationId, q.organisationId));
    if (q.incomplete) where.push(eq(documents.isComplete, q.incomplete === "false"));
    if (q.documentTypeId) where.push(eq(documents.documentTypeId, q.documentTypeId));
    if (q.nodeId) where.push(eq(documents.nodeId, q.nodeId));
    if (q.status) where.push(eq(documents.status, q.status));
    // Every word must appear somewhere: "bennani 2025" finds the folder whose name and series match.
    for (const word of (q.q ?? "").split(/\s+/).filter(Boolean).slice(0, 6)) {
      const like = `%${word.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
      where.push(or(
        ilike(documents.cote, like), ilike(documents.title, like), ilike(documents.series, like),
        sql`${documents.metadata}::text ilike ${like}`,
        sql`${documents.number}::text = ${word}`,
      )!);
    }
    const order = [asc(documents.series), asc(documents.number), asc(documents.cote)];
    if (!q.page) return this.db.select().from(documents).where(and(...where)).orderBy(...order);
    const [items, [{ total }]] = await Promise.all([
      this.db.select().from(documents).where(and(...where)).orderBy(...order)
        .limit(q.pageSize).offset((q.page - 1) * q.pageSize),
      this.db.select({ total: count() }).from(documents).where(and(...where)),
    ]);
    return { items, total, page: q.page, pageSize: q.pageSize };
  }

  /** Loads a folder and checks the caller may see it ("read") or change it ("write"). */
  async get(ctx: RequestContext, id: string, needed: "read" | "write" | "manage" = "read") {
    const [doc] = await this.db.select().from(documents).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, id)));
    if (!doc) throw new NotFoundException("Document not found");
    await this.tenancy.assertOrganisationAccess(ctx, doc.organisationId, needed);
    return doc;
  }

  /** Full folder card: where it is, its pieces and their status, its history. */
  async card(ctx: RequestContext, id: string) {
    const doc = await this.get(ctx, id);
    const box = await this.locations.getNode(ctx, doc.nodeId);
    const [location, pieces, history] = await Promise.all([
      this.locations.breadcrumb(box),
      this.db.select().from(dossierPieces).where(eq(dossierPieces.documentId, id)).orderBy(asc(dossierPieces.createdAt)),
      this.history.forDocument(ctx, id),
    ]);
    return { ...doc, location, pieces, history };
  }

  /** A folder too big for its box moves whole to another box. */
  async move(ctx: RequestContext, id: string, dto: MoveDocumentDto) {
    const doc = await this.get(ctx, id, "write");
    assertFolderStatus(doc, ON_HAND, "move it");
    const box = await this.locations.assertCanHoldFolder(ctx, dto.toNodeId, doc.organisationId);
    if (box.id === doc.nodeId) throw new BadRequestException("Already in this box");
    return this.db.transaction(async (tx) => {
      // Locked re-read: a loan or a destruction may have started since the check above.
      const [now] = await tx.select().from(documents).where(eq(documents.id, id)).for("update");
      assertFolderStatus(now, ON_HAND, "move it");
      if (now.nodeId !== doc.nodeId) throw new BadRequestException("The folder was moved meanwhile, reload it");
      const [moved] = await tx.update(documents).set({ nodeId: box.id }).where(eq(documents.id, id)).returning();
      await this.history.record(tx, ctx, { documentId: id, action: "moved", fromNodeId: doc.nodeId, toNodeId: box.id });
      return moved;
    });
  }

  /** Freeze (litige, contrôle fiscal) or unfreeze a folder. A frozen folder is never proposed for destruction. */
  async setLegalHold(ctx: RequestContext, id: string, dto: LegalHoldDto) {
    const doc = await this.get(ctx, id, "manage");
    assertFolderNotGone(doc, dto.hold ? "freeze it" : "unfreeze it");
    if (doc.legalHold === dto.hold) throw new BadRequestException(dto.hold ? "Already frozen" : "Not frozen");
    return this.db.transaction(async (tx) => {
      // Conditional update: of two identical clicks, only the first one changes the row.
      const [d] = await tx.update(documents)
        .set({ legalHold: dto.hold, legalHoldReason: dto.hold ? dto.reason : null })
        .where(and(eq(documents.id, id), eq(documents.legalHold, !dto.hold))).returning();
      if (!d) throw new BadRequestException(dto.hold ? "Already frozen" : "Not frozen");
      await this.history.record(tx, ctx, { documentId: id, action: "updated", details: { legalHold: dto.hold, reason: dto.reason ?? null } });
      return d;
    });
  }

  private async computeRetention(typeId: string, documentDate?: Date) {
    const rule = await this.types.retention(typeId);
    // keep_forever: no end date, so the folder never reaches the destruction list.
    if (!rule || !documentDate || rule.finalAction === "keep_forever") return undefined;
    const until = new Date(documentDate);
    until.setFullYear(until.getFullYear() + rule.keepYears);
    return until;
  }
}
