import { pgTable, uuid, text, index } from "drizzle-orm/pg-core";
import { id, tenantId, ts } from "./core";
import { documents } from "./documents";
import { requestStatus, requestType } from "./enums";
import { nodes } from "./locations";
import { organisations, users } from "./tenancy";

// ======================================================================
// 12. Requests (copy, original, loan, destruction, transfer, restitution)
//     A restitution targets a whole organisation; its boxes/folders go in request_items.
// ======================================================================

export const documentRequests = pgTable("document_requests", {
  id: id(),
  tenantId: tenantId(),
  type: requestType("type").notNull(),
  status: requestStatus("status").notNull().default("pending"),
  documentId: uuid("document_id").references(() => documents.id),          // single-folder requests
  organisationId: uuid("organisation_id").references(() => organisations.id), // restitution
  requestedBy: uuid("requested_by").notNull().references(() => users.id),
  handledBy: uuid("handled_by").references(() => users.id),
  reason: text("reason"),
  targetNodeId: uuid("target_node_id").references(() => nodes.id),
  dueAt: ts("due_at"),
  // on-site consultation ("original"): who came, and how long they had the folder
  visitorName: text("visitor_name"),
  visitorOrganisation: text("visitor_organisation"),
  consultedFrom: ts("consulted_from"),
  consultedUntil: ts("consulted_until"),
  requestedAt: ts("requested_at").notNull().defaultNow(),
  closedAt: ts("closed_at"),
}, (t) => [
  index("requests_document_idx").on(t.documentId),
  index("requests_org_idx").on(t.organisationId),
  index("requests_tenant_status_idx").on(t.tenantId, t.status),
]);

export const requestItems = pgTable("request_items", {
  id: id(),
  tenantId: tenantId(),
  requestId: uuid("request_id").notNull().references(() => documentRequests.id, { onDelete: "cascade" }),
  nodeId: uuid("node_id").references(() => nodes.id),        // a whole box
  documentId: uuid("document_id").references(() => documents.id),
  handedOverAt: ts("handed_over_at"),
}, (t) => [index("request_items_request_idx").on(t.requestId)]);
