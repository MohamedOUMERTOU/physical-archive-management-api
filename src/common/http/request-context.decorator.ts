import { createParamDecorator, ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { Role } from "../auth/decorators";

/** Who is calling. Every service method takes it and filters every query on tenantId. */
export type RequestContext = { tenantId: string; userId: string; role: Role };

/** Reads the caller that AuthGuard put on the request after checking the JWT. */
export const Ctx = createParamDecorator((_: unknown, ec: ExecutionContext): RequestContext => {
  const user = ec.switchToHttp().getRequest().user as RequestContext | undefined;
  if (!user) throw new UnauthorizedException();
  return user;
});
