import { pgTable, uuid, text, uniqueIndex, index, type AnyPgColumn } from "drizzle-orm/pg-core";
import { createdAt, id, tenantId } from "./core";
import { nodes } from "./locations";
import { organisations } from "./tenancy";

// ======================================================================
// 6. Classification nodes (plan de classement). Root = an organisation (GX > 2025 > Factures)
// ======================================================================
export const classificationNodes = pgTable("classification_nodes", {
  id: id(),
  tenantId: tenantId(),
  organisationId: uuid("organisation_id").references(() => organisations.id),
  parentId: uuid("parent_id").references((): AnyPgColumn => classificationNodes.id, { onDelete: "restrict" }),
  code: text("code").notNull(),
  label: text("label").notNull(),
  path: text("path").notNull(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("classification_tenant_code_uq").on(t.tenantId, t.code),
  index("classification_parent_idx").on(t.parentId),
  index("classification_path_idx").on(t.path),
]);
