import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, eq, inArray } from "drizzle-orm";
import { DB, Db, Tx } from "../../database/database.module";
import { documents, dossierPieces, nodes } from "../../database/schema";
import { RequestContext } from "../../common/http/request-context.decorator";
import { CompletenessService } from "../documents/completeness.service";
import { DocumentsService } from "../documents/documents.service";
import { HistoryService } from "../history/history.service";
import { LocationsService } from "../locations/locations.service";
import { TenancyService } from "../tenancy/tenancy.service";
import { assertFolderNotGone, assertFolderStatus, ON_HAND } from "../../common/rules/folder-status";
import { AddPieceDto, FilePieceDto, ReceivePieceDto, WithdrawPieceDto } from "./pieces.dto";

type PieceStatus = typeof dossierPieces.$inferSelect["status"];

/**
 * Life of a piece inside a folder (pieces have no QR of their own):
 *   missing ──receive──▶ received ──file (scan box)──▶ filed ──withdraw──▶ withdrawn
 *                        (bureau d'ordre)              (in the folder)      (+ discharge filed)
 */
@Injectable()
export class PiecesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly documents: DocumentsService,
    private readonly locations: LocationsService,
    private readonly completeness: CompletenessService,
    private readonly history: HistoryService,
    private readonly tenancy: TenancyService,
  ) {}

  /** A piece that is not in the type's checklist. */
  async add(ctx: RequestContext, documentId: string, dto: AddPieceDto) {
    const doc = await this.documents.get(ctx, documentId, "write");
    assertFolderNotGone(doc, "add a piece");
    const [piece] = await this.db.insert(dossierPieces).values({ tenantId: ctx.tenantId, documentId, label: dto.label }).returning();
    return piece;
  }

  /** Bureau d'ordre: the client brought the piece. */
  async receive(ctx: RequestContext, documentId: string, pieceId: string, dto: ReceivePieceDto) {
    const doc = await this.documents.get(ctx, documentId, "write");
    assertFolderNotGone(doc, "receive a piece");
    await this.getPiece(ctx, documentId, pieceId, "missing");
    if (dto.heldAtNodeId) await this.locations.assertIsTransit(ctx, dto.heldAtNodeId);
    return this.db.transaction(async (tx) => {
      const piece = await this.step(tx, pieceId, "missing", {
        status: "received", receivedAt: new Date(), receivedBy: ctx.userId, heldAtNodeId: dto.heldAtNodeId, note: dto.note,
      });
      await this.history.record(tx, ctx, { documentId, pieceId, action: "piece_received" });
      return piece;
    });
  }

  /** In the archive room: the scanned box must be the folder's box, otherwise refused. */
  async file(ctx: RequestContext, documentId: string, pieceId: string, dto: FilePieceDto) {
    const doc = await this.documents.get(ctx, documentId, "write");
    assertFolderStatus(doc, ON_HAND, "file a piece into it (it is not in its box)");
    await this.getPiece(ctx, documentId, pieceId, "received");
    const box = await this.locations.getNode(ctx, doc.nodeId);
    if (box.qrCode !== dto.scannedQr) {
      throw new BadRequestException(`Wrong box: this folder is in ${box.cote}, not in the box you scanned`);
    }
    return this.db.transaction(async (tx) => {
      const piece = await this.step(tx, pieceId, "received", {
        status: "filed", filedAt: new Date(), filedBy: ctx.userId, heldAtNodeId: null,
      });
      await this.history.record(tx, ctx, { documentId, pieceId, action: "piece_filed", toNodeId: box.id });
      const folderComplete = await this.completeness.refresh(tx, documentId);
      return { piece, folderComplete };
    });
  }

  /** The piece leaves for good (e.g. a diploma). The signed discharge is filed in its place. */
  async withdraw(ctx: RequestContext, documentId: string, pieceId: string, dto: WithdrawPieceDto) {
    const doc = await this.documents.get(ctx, documentId, "write");
    assertFolderStatus(doc, ON_HAND, "withdraw a piece (it is not in its box)");
    const original = await this.getPiece(ctx, documentId, pieceId, "filed");
    return this.db.transaction(async (tx) => {
      const now = new Date();
      // Lock the piece first, so a second click waits here and then fails on the status check.
      await this.step(tx, pieceId, "filed", {});
      const [discharge] = await tx.insert(dossierPieces).values({
        tenantId: ctx.tenantId, documentId, label: dto.dischargeLabel, isDischarge: true, status: "filed",
        receivedAt: now, receivedBy: ctx.userId, filedAt: now, filedBy: ctx.userId, note: `Pour : ${original.label}`,
      }).returning();
      const [piece] = await tx.update(dossierPieces).set({
        status: "withdrawn", withdrawnAt: now, withdrawnHandledBy: ctx.userId,
        withdrawnToName: dto.toName, withdrawnToRelation: dto.toRelation, dischargePieceId: discharge.id,
      }).where(eq(dossierPieces.id, pieceId)).returning();
      await this.history.record(tx, ctx, {
        documentId, pieceId, action: "piece_withdrawn",
        details: { toName: dto.toName, toRelation: dto.toRelation, dischargePieceId: discharge.id },
      });
      return { piece, discharge };
    });
  }

  /** Everything waiting at the bureau d'ordre, oldest first, with the box to bring it to. */
  async pending(ctx: RequestContext) {
    const allowed = await this.tenancy.accessibleOrganisationIds(ctx);
    const where = [eq(dossierPieces.tenantId, ctx.tenantId), eq(dossierPieces.status, "received")];
    if (allowed) {
      if (!allowed.length) return [];
      where.push(inArray(documents.organisationId, allowed));
    }
    return this.db.select({
      pieceId: dossierPieces.id, label: dossierPieces.label, receivedAt: dossierPieces.receivedAt,
      documentId: documents.id, documentCote: documents.cote, boxCote: nodes.cote,
    }).from(dossierPieces)
      .innerJoin(documents, eq(documents.id, dossierPieces.documentId))
      .innerJoin(nodes, eq(nodes.id, documents.nodeId))
      .where(and(...where))
      .orderBy(asc(dossierPieces.receivedAt));
  }

  /**
   * Changes a piece only if it still has the expected status. Two people clicking at the same time:
   * the second update finds no row and gets a 400 instead of repeating the step.
   */
  private async step(tx: Tx, pieceId: string, mustBe: PieceStatus, changes: Partial<typeof dossierPieces.$inferInsert>) {
    const [piece] = await tx.select().from(dossierPieces).where(eq(dossierPieces.id, pieceId)).for("update");
    if (piece.status !== mustBe) throw new BadRequestException(`Piece must be "${mustBe}" for this action (now: ${piece.status})`);
    if (!Object.keys(changes).length) return piece;
    const [updated] = await tx.update(dossierPieces).set(changes).where(eq(dossierPieces.id, pieceId)).returning();
    return updated;
  }

  private async getPiece(ctx: RequestContext, documentId: string, pieceId: string, mustBe: PieceStatus) {
    const [piece] = await this.db.select().from(dossierPieces).where(and(
      eq(dossierPieces.tenantId, ctx.tenantId), eq(dossierPieces.documentId, documentId), eq(dossierPieces.id, pieceId),
    ));
    if (!piece) throw new NotFoundException("Piece not found in this folder");
    if (piece.status !== mustBe) throw new BadRequestException(`Piece must be "${mustBe}" for this action (now: ${piece.status})`);
    return piece;
  }
}
