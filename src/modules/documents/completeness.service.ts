import { Injectable } from "@nestjs/common";
import { and, eq, sql } from "drizzle-orm";
import { Tx } from "../../database/database.module";
import { documents, dossierPieces, requiredPieces } from "../../database/schema";
import { HistoryService } from "../history/history.service";

/**
 * One rule, one place: a folder is complete when every MANDATORY expected piece
 * is filed (or withdrawn, with its discharge in the folder).
 */
@Injectable()
export class CompletenessService {
  constructor(private readonly history: HistoryService) {}

  async refresh(tx: Tx, documentId: string): Promise<boolean> {
    const [{ open }] = await tx.select({
      open: sql<number>`count(*) filter (where ${dossierPieces.status} not in ('filed','withdrawn'))`.mapWith(Number),
    }).from(dossierPieces)
      .innerJoin(requiredPieces, eq(requiredPieces.id, dossierPieces.requiredPieceId))
      .where(and(eq(dossierPieces.documentId, documentId), eq(requiredPieces.mandatory, true)));

    const complete = open === 0;
    const [doc] = await tx.select({ isComplete: documents.isComplete, tenantId: documents.tenantId })
      .from(documents).where(eq(documents.id, documentId));
    if (doc.isComplete !== complete) {
      await tx.update(documents).set({ isComplete: complete }).where(eq(documents.id, documentId));
      if (complete) await this.history.record(tx, { tenantId: doc.tenantId }, { documentId, action: "folder_completed" });
    }
    return complete;
  }
}
