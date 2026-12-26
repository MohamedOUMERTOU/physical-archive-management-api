import { pgTable, uuid, text, integer, boolean, jsonb, uniqueIndex, index, type AnyPgColumn } from "drizzle-orm/pg-core";
import { createdAt, id, tenantId } from "./core";
import { nodeKind, nodeStatus } from "./enums";
import { organisations } from "./tenancy";

// ======================================================================
// 4. Level types (client-defined physical levels: Room > Shelf > Box)
// ======================================================================
export const levelTypes = pgTable("level_types", {
  id: id(),
  tenantId: tenantId(),
  name: text("name").notNull(),
  depth: integer("depth").notNull(),
  canHoldDocuments: boolean("can_hold_documents").notNull().default(false),
}, (t) => [uniqueIndex("level_types_tenant_depth_uq").on(t.tenantId, t.depth)]);

// ======================================================================
// 5. Nodes (physical tree). Only boxes carry a QR.
//    A box belongs to ONE organisation; rooms and shelves are shared (organisation_id null).
// ======================================================================
export type NodeLayout = { face: "f1" | "f2" | "f3" | "f4" | "centre"; order: number; offset: number };

export const nodes = pgTable("nodes", {
  id: id(),
  tenantId: tenantId(),
  parentId: uuid("parent_id").references((): AnyPgColumn => nodes.id, { onDelete: "restrict" }),
  levelTypeId: uuid("level_type_id").notNull().references(() => levelTypes.id),
  organisationId: uuid("organisation_id").references(() => organisations.id),
  kind: nodeKind("kind").notNull().default("standard"),
  status: nodeStatus("status").notNull().default("active"),
  cote: text("cote").notNull(),                  // e.g. "S1-E05-B03"
  qrCode: text("qr_code"),                       // opaque unique id printed on the label; never the location
  label: text("label"),
  path: text("path").notNull(),                  // materialized path for subtree queries
  capacity: integer("capacity"),
  // Where a cabinet or rack stands on the room plan: which wall (or the centre), its order there and a
  // small slide along the wall (-100..100 % of its free space). Null = placed automatically. Display only.
  layout: jsonb("layout").$type<NodeLayout>(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("nodes_tenant_cote_uq").on(t.tenantId, t.cote),
  uniqueIndex("nodes_qr_uq").on(t.qrCode),
  index("nodes_parent_idx").on(t.parentId),
  index("nodes_path_idx").on(t.path),
  index("nodes_org_idx").on(t.organisationId),
]);
