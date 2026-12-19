import { pgTable, uuid, text, integer, boolean, jsonb, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, tenantId } from "./core";
import { fieldDataType, finalAction } from "./enums";

// ======================================================================
// 7. Document types (client-defined: "Dossier d'inscription", "Facture"...)
// ======================================================================
export const documentTypes = pgTable("document_types", {
  id: id(),
  tenantId: tenantId(),
  name: text("name").notNull(),
  description: text("description"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("document_types_tenant_name_uq").on(t.tenantId, t.name)]);

// ======================================================================
// 8. Metadata fields (custom fields per document type)
// ======================================================================
export const metadataFields = pgTable("metadata_fields", {
  id: id(),
  tenantId: tenantId(),
  documentTypeId: uuid("document_type_id").notNull()
    .references(() => documentTypes.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  label: text("label").notNull(),
  dataType: fieldDataType("data_type").notNull(),
  required: boolean("required").notNull().default(false),
  options: jsonb("options").$type<string[]>(),
  position: integer("position").notNull().default(0),
  searchable: boolean("searchable").notNull().default(true),
}, (t) => [uniqueIndex("metadata_fields_type_key_uq").on(t.documentTypeId, t.key)]);

// ======================================================================
// 9. Required pieces (checklist per document type: birth certificate, photos, diploma...)
// ======================================================================
export const requiredPieces = pgTable("required_pieces", {
  id: id(),
  tenantId: tenantId(),
  documentTypeId: uuid("document_type_id").notNull()
    .references(() => documentTypes.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  mandatory: boolean("mandatory").notNull().default(true),
  position: integer("position").notNull().default(0),
}, (t) => [uniqueIndex("required_pieces_type_label_uq").on(t.documentTypeId, t.label)]);

// ======================================================================
// 14. Retention rules
// ======================================================================

export const retentionRules = pgTable("retention_rules", {
  id: id(),
  tenantId: tenantId(),
  documentTypeId: uuid("document_type_id").notNull()
    .references(() => documentTypes.id, { onDelete: "cascade" }),
  keepYears: integer("keep_years").notNull(),
  finalAction: finalAction("final_action").notNull().default("review"),
  legalBasis: text("legal_basis"),
}, (t) => [uniqueIndex("retention_rules_type_uq").on(t.documentTypeId)]);
