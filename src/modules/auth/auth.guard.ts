import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { IS_PUBLIC, Role, ROLES } from "../../common/auth/decorators";
import { RequestContext } from "../../common/http/request-context.decorator";

/** Global guard: every route needs a valid Bearer token unless marked @Public(); @Roles() then filters by role. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly reflector: Reflector) {}

  async canActivate(ec: ExecutionContext) {
    const targets = [ec.getHandler(), ec.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = ec.switchToHttp().getRequest();
    const [scheme, token] = String(req.headers.authorization ?? "").split(" ");
    if (scheme !== "Bearer" || !token) throw new UnauthorizedException("Missing Bearer token");
    try {
      const p = await this.jwt.verifyAsync<{ sub: string; tid: string; role: Role }>(token);
      req.user = { userId: p.sub, tenantId: p.tid, role: p.role } satisfies RequestContext;
    } catch {
      throw new UnauthorizedException("Invalid or expired token");
    }

    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES, targets);
    if (roles && !roles.includes(req.user.role)) {
      throw new ForbiddenException(`Reserved to: ${roles.join(", ")}`);
    }
    return true;
  }
}
