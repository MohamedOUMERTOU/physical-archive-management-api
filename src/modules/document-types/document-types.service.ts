import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, count, eq, inArray, isNotNull, notInArray, sql } from "drizzle-orm";
import { DB, Db } from "../../database/database.module";
import { documents, documentTypes, dossierPieces, metadataFields, requiredPieces, retentionRules } from "../../database/schema";
import { CompletenessService } from "../documents/completeness.service";
import { RequestContext } from "../../common/http/request-context.decorator";
import { zodError } from "../../common/http/zod-validation.pipe";
import { CreateDocumentTypeDto, UpdateDocumentTypeDto } from "./document-types.dto";
import { buildMetadataSchema } from "./metadata-schema.builder";

/** What a kind of folder looks like: its custom fields, its expected pieces, how long to keep it. */
@Injectable()
export class DocumentTypesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly completeness: CompletenessService,
  ) {}

  create(ctx: RequestContext, dto: CreateDocumentTypeDto) {
    return this.db.transaction(async (tx) => {
      const t = ctx.tenantId;
      const [type] = await tx.insert(documentTypes).values({ tenantId: t, name: dto.name, description: dto.description }).returning();
      if (dto.fields.length) {
        await tx.insert(metadataFields).values(dto.fields.map((f, i) => ({ ...f, tenantId: t, documentTypeId: type.id, position: i })));
      }
      if (dto.requiredPieces.length) {
        await tx.insert(requiredPieces).values(dto.requiredPieces.map((p, i) => ({ ...p, tenantId: t, documentTypeId: type.id, position: i })));
      }
      if (dto.retention) await tx.insert(retentionRules).values({ ...dto.retention, tenantId: t, documentTypeId: type.id });
      return type;
    });
  }

  /**
   * Changes a type that folders may already use. What those folders hold is protected:
   * - a field keeps its key and data type (folders store values under that key);
   * - a new expected piece is added as "missing" to the folders still here, and completeness is recomputed;
   * - an expected piece already tracked in a folder cannot be removed (make it optional instead);
   * - the retention end of the folders still here is recomputed from their document date.
   */
  async update(ctx: RequestContext, id: string, dto: UpdateDocumentTypeDto) {
    await this.get(ctx, id);
    const [oldFields, oldPieces] = await Promise.all([this.fields(id), this.requiredPieces(id)]);

    await this.db.transaction(async (tx) => {
      const t = ctx.tenantId;
      await tx.update(documentTypes).set({ name: dto.name, description: dto.description ?? null }).where(eq(documentTypes.id, id));

      // ---- fields ---- (removed ones go first, so a field removed and added back with the same key works)
      const keptFieldIds = new Set(dto.fields.flatMap((f) => (f.id ? [f.id] : [])));
      const droppedFields = oldFields.filter((o) => !keptFieldIds.has(o.id)).map((o) => o.id);
      if (droppedFields.length) await tx.delete(metadataFields).where(inArray(metadataFields.id, droppedFields));
      for (const [position, f] of dto.fields.entries()) {
        const { id: fieldId, ...values } = f;
        if (!fieldId) {
          await tx.insert(metadataFields).values({ ...values, tenantId: t, documentTypeId: id, position });
          continue;
        }
        const old = oldFields.find((o) => o.id === fieldId);
        if (!old) throw new BadRequestException(`Field ${fieldId} is not part of this type`);
        if (old.key !== f.key || old.dataType !== f.dataType) {
          throw new BadRequestException(`Field "${old.label}": its key and data type cannot change, folders already hold values under it`);
        }
        await tx.update(metadataFields)
          .set({ label: f.label, required: f.required, options: f.options ?? null, searchable: f.searchable, position })
          .where(eq(metadataFields.id, fieldId));
      }
      // ---- expected pieces ----
      const keptPieceIds = new Set<string>();
      const addedPieceIds: string[] = [];
      for (const [position, p] of dto.requiredPieces.entries()) {
        if (!p.id) {
          const [added] = await tx.insert(requiredPieces)
            .values({ label: p.label, mandatory: p.mandatory, tenantId: t, documentTypeId: id, position }).returning();
          addedPieceIds.push(added.id);
          continue;
        }
        if (!oldPieces.some((o) => o.id === p.id)) throw new BadRequestException(`Piece ${p.id} is not part of this type`);
        keptPieceIds.add(p.id);
        await tx.update(requiredPieces).set({ label: p.label, mandatory: p.mandatory, position }).where(eq(requiredPieces.id, p.id));
        // Folders show the piece under its own label: keep them in step.
        await tx.update(dossierPieces).set({ label: p.label }).where(eq(dossierPieces.requiredPieceId, p.id));
      }
      for (const old of oldPieces.filter((o) => !keptPieceIds.has(o.id))) {
        const [{ n }] = await tx.select({ n: count() }).from(dossierPieces).where(eq(dossierPieces.requiredPieceId, old.id));
        if (n > 0) {
          throw new BadRequestException(`"${old.label}" is already tracked in ${n} folder(s): it cannot be removed, make it optional instead`);
        }
        await tx.delete(requiredPieces).where(eq(requiredPieces.id, old.id));
      }

      const folders = await tx.select({ id: documents.id }).from(documents).where(and(
        eq(documents.tenantId, t), eq(documents.documentTypeId, id), notInArray(documents.status, ["destroyed", "restituted"]),
      ));
      if (addedPieceIds.length && folders.length) {
        const added = await tx.select().from(requiredPieces).where(inArray(requiredPieces.id, addedPieceIds));
        await tx.insert(dossierPieces).values(folders.flatMap((f) => added.map((p) => ({
          tenantId: t, documentId: f.id, requiredPieceId: p.id, label: p.label,
        })))).onConflictDoNothing();
      }
      for (const f of folders) await this.completeness.refresh(tx, f.id);

      // ---- retention ----
      if (dto.retention) {
        await tx.insert(retentionRules).values({ ...dto.retention, legalBasis: dto.retention.legalBasis ?? null, tenantId: t, documentTypeId: id })
          .onConflictDoUpdate({ target: retentionRules.documentTypeId, set: { ...dto.retention, legalBasis: dto.retention.legalBasis ?? null } });
      } else {
        await tx.delete(retentionRules).where(eq(retentionRules.documentTypeId, id));
      }
      const stillHere = and(eq(documents.tenantId, t), eq(documents.documentTypeId, id), notInArray(documents.status, ["destroyed", "restituted"]));
      if (dto.retention && dto.retention.finalAction !== "keep_forever") {
        await tx.update(documents)
          .set({ retentionUntil: sql`${documents.documentDate} + make_interval(years => ${dto.retention.keepYears}::int)` })
          .where(and(stillHere, isNotNull(documents.documentDate)));
      } else {
        await tx.update(documents).set({ retentionUntil: null }).where(stillHere);
      }
    });
    return this.getFull(ctx, id);
  }

  /**
   * Deletes a type that no folder uses, with its fields, expected pieces and retention rule.
   * A type in use is refused: its folders need it (metadata schema, completeness, retention).
   */
  async remove(ctx: RequestContext, id: string) {
    await this.get(ctx, id);
    const [{ n }] = await this.db.select({ n: count() }).from(documents)
      .where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.documentTypeId, id)));
    if (n > 0) throw new ConflictException(`Type in use by ${n} folder(s): it cannot be deleted`);
    await this.db.transaction(async (tx) => {
      await tx.delete(metadataFields).where(eq(metadataFields.documentTypeId, id));
      await tx.delete(requiredPieces).where(eq(requiredPieces.documentTypeId, id));
      await tx.delete(retentionRules).where(eq(retentionRules.documentTypeId, id));
      await tx.delete(documentTypes).where(and(eq(documentTypes.tenantId, ctx.tenantId), eq(documentTypes.id, id)));
    });
    return { deleted: true };
  }

  list(ctx: RequestContext) {
    return this.db.select().from(documentTypes).where(eq(documentTypes.tenantId, ctx.tenantId));
  }

  async get(ctx: RequestContext, id: string) {
    const [type] = await this.db.select().from(documentTypes)
      .where(and(eq(documentTypes.tenantId, ctx.tenantId), eq(documentTypes.id, id)));
    if (!type) throw new NotFoundException("Document type not found");
    return type;
  }

  /** Type with its fields, expected pieces and retention rule. */
  async getFull(ctx: RequestContext, id: string) {
    const type = await this.get(ctx, id);
    const [fields, pieces, retention] = await Promise.all([this.fields(id), this.requiredPieces(id), this.retention(id)]);
    return { ...type, fields, requiredPieces: pieces, retention };
  }

  fields(typeId: string) {
    return this.db.select().from(metadataFields).where(eq(metadataFields.documentTypeId, typeId)).orderBy(asc(metadataFields.position));
  }

  requiredPieces(typeId: string) {
    return this.db.select().from(requiredPieces).where(eq(requiredPieces.documentTypeId, typeId)).orderBy(asc(requiredPieces.position));
  }

  async retention(typeId: string) {
    const [rule] = await this.db.select().from(retentionRules).where(eq(retentionRules.documentTypeId, typeId));
    return rule ?? null;
  }

  /** Checks a folder's metadata against its type and returns the cleaned values. */
  async validateMetadata(typeId: string, metadata: Record<string, unknown>) {
    const result = buildMetadataSchema(await this.fields(typeId)).safeParse(metadata);
    if (!result.success) throw zodError("Invalid metadata", result.error, ["metadata"]);
    return result.data as Record<string, unknown>;
  }
}
