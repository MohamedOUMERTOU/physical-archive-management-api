import { pgTable, uuid, text, index, type AnyPgColumn } from "drizzle-orm/pg-core";
import { id, tenantId, ts } from "./core";
import { documents } from "./documents";
import { incidentStatus, incidentType, inventoryResult } from "./enums";
import { nodes } from "./locations";
import { users } from "./tenancy";

// ======================================================================
// 16. Incidents (box or folder lost, damaged, found again)
// ======================================================================

export const incidents = pgTable("incidents", {
  id: id(),
  tenantId: tenantId(),
  type: incidentType("type").notNull(),
  status: incidentStatus("status").notNull().default("open"),
  nodeId: uuid("node_id").references(() => nodes.id),          // a box
  documentId: uuid("document_id").references(() => documents.id), // or a single folder
  inventoryCheckId: uuid("inventory_check_id")
    .references((): AnyPgColumn => inventoryChecks.id),          // when found during a récolement
  reportedBy: uuid("reported_by").notNull().references(() => users.id),
  reportedAt: ts("reported_at").notNull().defaultNow(),
  description: text("description"),
  resolution: text("resolution"),                                // restored, re-boxed, declared lost to client...
  resolvedBy: uuid("resolved_by").references(() => users.id),
  resolvedAt: ts("resolved_at"),
  clientNotifiedAt: ts("client_notified_at"),
}, (t) => [
  index("incidents_tenant_status_idx").on(t.tenantId, t.status),
  index("incidents_node_idx").on(t.nodeId),
  index("incidents_document_idx").on(t.documentId),
]);

// ======================================================================
// 17. Inventory checks (récolement)
// ======================================================================

export const inventoryChecks = pgTable("inventory_checks", {
  id: id(),
  tenantId: tenantId(),
  campaign: text("campaign").notNull(),
  nodeId: uuid("node_id").notNull().references(() => nodes.id),
  documentId: uuid("document_id").references(() => documents.id),
  scannedCode: text("scanned_code"),
  result: inventoryResult("result").notNull(),
  checkedBy: uuid("checked_by").notNull().references(() => users.id),
  checkedAt: ts("checked_at").notNull().defaultNow(),
  note: text("note"),
}, (t) => [
  index("inventory_campaign_idx").on(t.tenantId, t.campaign),
  index("inventory_document_idx").on(t.documentId),
]);
