import { Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { and, eq } from "drizzle-orm";
import { DB, Db } from "../../database/database.module";
import { tenants, users } from "../../database/schema";
import { verifyPassword } from "../../common/auth/password";
import { RequestContext } from "../../common/http/request-context.decorator";
import { LoginDto } from "./auth.dto";

@Injectable()
export class AuthService {
  constructor(@Inject(DB) private readonly db: Db, private readonly jwt: JwtService) {}

  async login(dto: LoginDto) {
    const [row] = await this.db.select({ user: users }).from(users)
      .innerJoin(tenants, eq(tenants.id, users.tenantId))
      .where(and(eq(tenants.slug, dto.tenantSlug), eq(users.email, dto.email.toLowerCase())));
    // Same message whatever failed, so the API never tells which emails exist.
    if (!row || !(await verifyPassword(dto.password, row.user.passwordHash))) {
      throw new UnauthorizedException("Wrong tenant, email or password");
    }
    const { user } = row;
    const accessToken = await this.jwt.signAsync({ sub: user.id, tid: user.tenantId, role: user.role });
    return { accessToken, user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role } };
  }

  async me(ctx: RequestContext) {
    // With the cabinet's name and slug: each cabinet (tenant) is configured by its own admin.
    const [user] = await this.db.select({
      id: users.id, email: users.email, fullName: users.fullName, role: users.role,
      tenantId: users.tenantId, tenantName: tenants.name, tenantSlug: tenants.slug,
    }).from(users).innerJoin(tenants, eq(tenants.id, users.tenantId))
      .where(and(eq(users.tenantId, ctx.tenantId), eq(users.id, ctx.userId)));
    if (!user) throw new UnauthorizedException();
    return user;
  }
}
