import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, eq, inArray } from "drizzle-orm";
import { DB, Db } from "../../database/database.module";
import { documentRequests, organisations, tenants, userOrganisationAccess, users } from "../../database/schema";
import { hashPassword } from "../../common/auth/password";
import { RequestContext } from "../../common/http/request-context.decorator";
import { CreateOrganisationDto, CreateUserDto, GrantAccessDto, SetupDto } from "./tenancy.dto";

type AccessLevel = "read" | "write" | "manage";
const RANK: Record<AccessLevel, number> = { read: 1, write: 2, manage: 3 };

@Injectable()
export class TenancyService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Creates a SaaS customer and its first admin in one go. */
  async setup(dto: SetupDto) {
    const passwordHash = await hashPassword(dto.adminPassword);
    return this.db.transaction(async (tx) => {
      const [tenant] = await tx.insert(tenants).values({ name: dto.name, slug: dto.slug }).returning();
      const [admin] = await tx.insert(users)
        .values({ tenantId: tenant.id, email: dto.adminEmail, fullName: dto.adminName, role: "admin", passwordHash })
        .returning();
      return { tenantId: tenant.id, tenantSlug: tenant.slug, adminUserId: admin.id };
    });
  }

  // ---------- organisations ----------

  /** Admins see every organisation; others only those they were given access to. */
  async listOrganisations(ctx: RequestContext) {
    const allowed = await this.accessibleOrganisationIds(ctx);
    const where = [eq(organisations.tenantId, ctx.tenantId)];
    if (allowed) {
      if (!allowed.length) return [];
      where.push(inArray(organisations.id, allowed));
    }
    return this.db.select().from(organisations).where(and(...where));
  }

  async createOrganisation(ctx: RequestContext, dto: CreateOrganisationDto) {
    const [org] = await this.db.insert(organisations).values({ ...dto, tenantId: ctx.tenantId }).returning();
    return org;
  }

  /** Throws 404 if the organisation is not in this tenant. */
  async getOrganisation(ctx: RequestContext, id: string) {
    const [org] = await this.db.select().from(organisations)
      .where(and(eq(organisations.tenantId, ctx.tenantId), eq(organisations.id, id)));
    if (!org) throw new NotFoundException("Organisation not found");
    return org;
  }

  /**
   * New boxes and folders are refused once an organisation has left, or while its restitution
   * is open: everything listed in the restitution must be what is handed over.
   */
  async assertOrganisationOpen(ctx: RequestContext, id: string) {
    const org = await this.getOrganisation(ctx, id);
    if (org.status === "left") throw new BadRequestException(`${org.name} has left: nothing new can be stored for it`);
    const [open] = await this.db.select({ id: documentRequests.id }).from(documentRequests).where(and(
      eq(documentRequests.tenantId, ctx.tenantId), eq(documentRequests.organisationId, id),
      eq(documentRequests.type, "restitution"), inArray(documentRequests.status, ["pending", "approved", "delivered"]),
    ));
    if (open) throw new BadRequestException(`A restitution is open for ${org.name}: nothing new can be stored for it`);
    return org;
  }

  // ---------- users and access ----------

  async createUser(ctx: RequestContext, dto: CreateUserDto) {
    const { password, ...rest } = dto;
    const [user] = await this.db.insert(users)
      .values({ ...rest, tenantId: ctx.tenantId, passwordHash: await hashPassword(password) })
      .returning({ id: users.id, email: users.email, fullName: users.fullName, role: users.role });
    return user;
  }

  listUsers(ctx: RequestContext) {
    return this.db.select({ id: users.id, email: users.email, fullName: users.fullName, role: users.role })
      .from(users).where(eq(users.tenantId, ctx.tenantId));
  }

  async grantAccess(ctx: RequestContext, dto: GrantAccessDto) {
    await this.getOrganisation(ctx, dto.organisationId);
    const [access] = await this.db.insert(userOrganisationAccess)
      .values({ ...dto, tenantId: ctx.tenantId, grantedBy: ctx.userId })
      .onConflictDoUpdate({
        target: [userOrganisationAccess.userId, userOrganisationAccess.organisationId],
        set: { level: dto.level, grantedBy: ctx.userId, grantedAt: new Date() },
      })
      .returning();
    return access;
  }

  async revokeAccess(ctx: RequestContext, userId: string, organisationId: string) {
    await this.db.delete(userOrganisationAccess).where(and(
      eq(userOrganisationAccess.tenantId, ctx.tenantId),
      eq(userOrganisationAccess.userId, userId),
      eq(userOrganisationAccess.organisationId, organisationId),
    ));
    return { revoked: true };
  }

  listAccess(ctx: RequestContext) {
    return this.db.select().from(userOrganisationAccess).where(eq(userOrganisationAccess.tenantId, ctx.tenantId));
  }

  /** null = everything (admin). Otherwise the ids of the organisations this user may see (or, with minLevel, change). */
  async accessibleOrganisationIds(ctx: RequestContext, minLevel: AccessLevel = "read"): Promise<string[] | null> {
    if (ctx.role === "admin") return null;
    const rows = await this.db.select({ id: userOrganisationAccess.organisationId, level: userOrganisationAccess.level })
      .from(userOrganisationAccess)
      .where(and(eq(userOrganisationAccess.tenantId, ctx.tenantId), eq(userOrganisationAccess.userId, ctx.userId)));
    return rows.filter((r) => RANK[r.level] >= RANK[minLevel]).map((r) => r.id);
  }

  /**
   * The one place that decides if a user may touch an organisation's archives.
   * Admins always may. Others need a row in user_organisation_access with a high enough level.
   */
  async assertOrganisationAccess(ctx: RequestContext, organisationId: string, needed: AccessLevel) {
    if (ctx.role === "admin") return;
    const [row] = await this.db.select({ level: userOrganisationAccess.level }).from(userOrganisationAccess).where(and(
      eq(userOrganisationAccess.tenantId, ctx.tenantId),
      eq(userOrganisationAccess.userId, ctx.userId),
      eq(userOrganisationAccess.organisationId, organisationId),
    ));
    if (!row) throw new NotFoundException("Organisation not found"); // do not reveal it exists
    if (RANK[row.level] < RANK[needed]) throw new ForbiddenException(`Needs "${needed}" access to this organisation`);
  }
}
