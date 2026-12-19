import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { Public, Roles } from "../../common/auth/decorators";
import { ZodValidationPipe } from "../../common/http/zod-validation.pipe";
import { Ctx, RequestContext } from "../../common/http/request-context.decorator";
import { CreateOrganisationDto, CreateUserDto, GrantAccessDto, SetupDto } from "./tenancy.dto";
import { TenancyService } from "./tenancy.service";

@Controller()
export class TenancyController {
  constructor(private readonly tenancy: TenancyService) {}

  @Public()
  @Post("setup")
  setup(@Body(new ZodValidationPipe(SetupDto)) dto: SetupDto) {
    return this.tenancy.setup(dto);
  }

  @Get("organisations")
  listOrganisations(@Ctx() ctx: RequestContext) {
    return this.tenancy.listOrganisations(ctx);
  }

  @Roles("admin")
  @Post("organisations")
  createOrganisation(@Ctx() ctx: RequestContext, @Body(new ZodValidationPipe(CreateOrganisationDto)) dto: CreateOrganisationDto) {
    return this.tenancy.createOrganisation(ctx, dto);
  }

  @Roles("admin")
  @Get("users")
  listUsers(@Ctx() ctx: RequestContext) {
    return this.tenancy.listUsers(ctx);
  }

  @Roles("admin")
  @Post("users")
  createUser(@Ctx() ctx: RequestContext, @Body(new ZodValidationPipe(CreateUserDto)) dto: CreateUserDto) {
    return this.tenancy.createUser(ctx, dto);
  }

  @Roles("admin")
  @Get("access")
  listAccess(@Ctx() ctx: RequestContext) {
    return this.tenancy.listAccess(ctx);
  }

  @Roles("admin")
  @Post("access")
  grantAccess(@Ctx() ctx: RequestContext, @Body(new ZodValidationPipe(GrantAccessDto)) dto: GrantAccessDto) {
    return this.tenancy.grantAccess(ctx, dto);
  }

  @Roles("admin")
  @Delete("access/:userId/:organisationId")
  revokeAccess(
    @Ctx() ctx: RequestContext,
    @Param("userId", ParseUUIDPipe) userId: string,
    @Param("organisationId", ParseUUIDPipe) organisationId: string,
  ) {
    return this.tenancy.revokeAccess(ctx, userId, organisationId);
  }
}
