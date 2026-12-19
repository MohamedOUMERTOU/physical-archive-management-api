import { pgTable, uuid, text, boolean, uniqueIndex, index } from "drizzle-orm/pg-core";
import { id, tenantId, ts } from "./core";
import { documents } from "./documents";
import { destructionStatus } from "./enums";
import { organisations, users } from "./tenancy";

// ======================================================================
// 15. Destruction (élimination en fin de conservation)
//     proposed -> internal approval -> client approval -> executed (procès-verbal)
// ======================================================================

export const destructionBatches = pgTable("destruction_batches", {
  id: id(),
  tenantId: tenantId(),
  organisationId: uuid("organisation_id").notNull().references(() => organisations.id),
  status: destructionStatus("status").notNull().default("proposed"),
  proposedBy: uuid("proposed_by").notNull().references(() => users.id),
  proposedAt: ts("proposed_at").notNull().defaultNow(),
  approvedBy: uuid("approved_by").references(() => users.id),
  approvedAt: ts("approved_at"),
  clientApproverName: text("client_approver_name"),   // person at the client company who agreed
  clientApprovedAt: ts("client_approved_at"),
  executedBy: uuid("executed_by").references(() => users.id),
  executedAt: ts("executed_at"),
  method: text("method"),                             // shredding, certified provider...
  provider: text("provider"),
  pvNumber: text("pv_number"),                        // procès-verbal de destruction
  note: text("note"),
}, (t) => [
  uniqueIndex("destruction_pv_uq").on(t.tenantId, t.pvNumber),
  index("destruction_org_status_idx").on(t.organisationId, t.status),
]);

export const destructionItems = pgTable("destruction_items", {
  id: id(),
  tenantId: tenantId(),
  batchId: uuid("batch_id").notNull().references(() => destructionBatches.id, { onDelete: "cascade" }),
  documentId: uuid("document_id").notNull().references(() => documents.id),
  retentionUntilSnapshot: ts("retention_until_snapshot"), // value at proposal time, for the PV
  excluded: boolean("excluded").notNull().default(false), // removed from the batch during review
  exclusionReason: text("exclusion_reason"),
}, (t) => [uniqueIndex("destruction_items_batch_doc_uq").on(t.batchId, t.documentId)]);
