import { pgTable, uuid, text, integer, boolean, jsonb, uniqueIndex, index, type AnyPgColumn } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { classificationNodes } from "./classification";
import { createdAt, id, tenantId, ts } from "./core";
import { documentTypes, requiredPieces } from "./document-types";
import { documentStatus, pieceStatus } from "./enums";
import { nodes } from "./locations";
import { organisations, users } from "./tenancy";

// ======================================================================
// 10. Documents = the archive unit (the folder / dossier). It lives in a box (or a virtual box).
//     Folders are numbered one by one inside a series: (series, number) is unique.
// ======================================================================
export const documents = pgTable("documents", {
  id: id(),
  tenantId: tenantId(),
  organisationId: uuid("organisation_id").notNull().references(() => organisations.id),
  nodeId: uuid("node_id").notNull().references(() => nodes.id),
  classificationId: uuid("classification_id").references(() => classificationNodes.id),
  documentTypeId: uuid("document_type_id").notNull().references(() => documentTypes.id),
  cote: text("cote").notNull(),
  series: text("series"),                        // e.g. "INSCRIPTIONS-2025"
  number: integer("number"),                     // folder 1..n
  title: text("title"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
  isComplete: boolean("is_complete").notNull().default(false), // all mandatory pieces filed (kept in sync by the service)
  legalHold: boolean("legal_hold").notNull().default(false),   // gel (litige, contrôle fiscal): never proposed for destruction
  legalHoldReason: text("legal_hold_reason"),
  documentDate: ts("document_date"),
  retentionUntil: ts("retention_until"),
  status: documentStatus("status").notNull().default("in_place"),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("documents_tenant_cote_uq").on(t.tenantId, t.cote),
  uniqueIndex("documents_series_number_uq").on(t.tenantId, t.series, t.number)
    .where(sql`${t.number} is not null`),
  index("documents_node_idx").on(t.nodeId),
  index("documents_org_idx").on(t.organisationId),
  index("documents_classification_idx").on(t.classificationId),
  index("documents_retention_idx").on(t.tenantId, t.retentionUntil),
  index("documents_metadata_gin").using("gin", t.metadata),
]);

// ======================================================================
// 11. Dossier pieces (tracking of each piece of a folder; pieces have NO QR of their own)
//     missing -> received (at bureau d'ordre) -> filed (after scanning the box) ; or -> withdrawn
// ======================================================================
export const dossierPieces = pgTable("dossier_pieces", {
  id: id(),
  tenantId: tenantId(),
  documentId: uuid("document_id").notNull().references(() => documents.id, { onDelete: "cascade" }),
  requiredPieceId: uuid("required_piece_id").references(() => requiredPieces.id), // null = extra piece (e.g. a discharge)
  label: text("label").notNull(),
  isDischarge: boolean("is_discharge").notNull().default(false),
  status: pieceStatus("status").notNull().default("missing"),
  heldAtNodeId: uuid("held_at_node_id").references(() => nodes.id), // transit node while "received"
  receivedAt: ts("received_at"),
  receivedBy: uuid("received_by").references(() => users.id),
  filedAt: ts("filed_at"),
  filedBy: uuid("filed_by").references(() => users.id),
  // withdrawal (diploma handed over)
  withdrawnAt: ts("withdrawn_at"),
  withdrawnHandledBy: uuid("withdrawn_handled_by").references(() => users.id),
  withdrawnToName: text("withdrawn_to_name"),            // who took it
  withdrawnToRelation: text("withdrawn_to_relation"),    // "student", "proxy"...
  dischargePieceId: uuid("discharge_piece_id")
    .references((): AnyPgColumn => dossierPieces.id),    // the signed discharge, itself a piece of the folder
  note: text("note"),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("dossier_pieces_required_uq").on(t.documentId, t.requiredPieceId)
    .where(sql`${t.requiredPieceId} is not null`),
  index("dossier_pieces_status_idx").on(t.tenantId, t.status),   // "received but not filed" list
  index("dossier_pieces_document_idx").on(t.documentId),
]);
