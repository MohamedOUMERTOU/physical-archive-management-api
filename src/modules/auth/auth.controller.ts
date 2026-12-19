import { Body, Controller, Get, Post } from "@nestjs/common";
import { Public } from "../../common/auth/decorators";
import { ZodValidationPipe } from "../../common/http/zod-validation.pipe";
import { Ctx, RequestContext } from "../../common/http/request-context.decorator";
import { LoginDto } from "./auth.dto";
import { AuthService } from "./auth.service";

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post("login")
  login(@Body(new ZodValidationPipe(LoginDto)) dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Get("me")
  me(@Ctx() ctx: RequestContext) {
    return this.auth.me(ctx);
  }
}
