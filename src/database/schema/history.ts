import { pgTable, uuid, jsonb, index } from "drizzle-orm/pg-core";
import { id, tenantId, ts } from "./core";
import { documents, dossierPieces } from "./documents";
import { eventAction } from "./enums";
import { nodes } from "./locations";
import { documentRequests } from "./requests";
import { users } from "./tenancy";

// ======================================================================
// 13. Document events (append-only history)
// ======================================================================

export const documentEvents = pgTable("document_events", {
  id: id(),
  tenantId: tenantId(),
  documentId: uuid("document_id").references(() => documents.id),
  nodeId: uuid("node_id").references(() => nodes.id),            // events on a box (move, restitution)
  pieceId: uuid("piece_id").references(() => dossierPieces.id),  // events on a piece
  action: eventAction("action").notNull(),
  actorId: uuid("actor_id").references(() => users.id),
  requestId: uuid("request_id").references(() => documentRequests.id),
  fromNodeId: uuid("from_node_id").references(() => nodes.id),
  toNodeId: uuid("to_node_id").references(() => nodes.id),
  details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
  occurredAt: ts("occurred_at").notNull().defaultNow(),
}, (t) => [
  index("events_document_time_idx").on(t.documentId, t.occurredAt),
  index("events_node_time_idx").on(t.nodeId, t.occurredAt),
  index("events_tenant_time_idx").on(t.tenantId, t.occurredAt),
]);
// Append-only: a trigger (migration 0002_events_append_only) makes the database refuse UPDATE, DELETE and TRUNCATE here.
