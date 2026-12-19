import { pgTable, uuid, text, boolean, uniqueIndex, index } from "drizzle-orm/pg-core";
import { createdAt, id, tenantId, ts } from "./core";
import { accessLevel, orgStatus, userRole } from "./enums";

// ======================================================================
// 2. Organisations (the tenant's own clients, e.g. company GX; one row marked internal for the firm itself)
// ======================================================================
export const organisations = pgTable("organisations", {
  id: id(),
  tenantId: tenantId(),
  name: text("name").notNull(),
  isInternal: boolean("is_internal").notNull().default(false),
  status: orgStatus("status").notNull().default("active"),
  leftAt: ts("left_at"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("organisations_tenant_name_uq").on(t.tenantId, t.name)]);

// ======================================================================
// 3. Users
// ======================================================================
export const users = pgTable("users", {
  id: id(),
  tenantId: tenantId(),
  email: text("email").notNull(),
  fullName: text("full_name").notNull(),
  passwordHash: text("password_hash"),           // scrypt "salt:hash"; null = cannot log in yet
  role: userRole("role").notNull().default("viewer"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("users_tenant_email_uq").on(t.tenantId, t.email)]);

// 3b. Access per organisation: a non-admin user only sees the organisations listed here.
export const userOrganisationAccess = pgTable("user_organisation_access", {
  id: id(),
  tenantId: tenantId(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  organisationId: uuid("organisation_id").notNull().references(() => organisations.id, { onDelete: "cascade" }),
  level: accessLevel("level").notNull().default("read"),
  grantedBy: uuid("granted_by").references(() => users.id),
  grantedAt: ts("granted_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("uoa_user_org_uq").on(t.userId, t.organisationId),
  index("uoa_org_idx").on(t.organisationId),
]);
