import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { CanWrite, Roles } from "../../common/auth/decorators";
import { ZodValidationPipe } from "../../common/http/zod-validation.pipe";
import { Ctx, RequestContext } from "../../common/http/request-context.decorator";
import { CreateRequestDto, CreateRestitutionDto, ListRequestsQuery, RejectRequestDto } from "./requests.dto";
import { RequestsService } from "./requests.service";

@Controller("requests")
export class RequestsController {
  constructor(private readonly requests: RequestsService) {}

  @Get()
  list(@Ctx() ctx: RequestContext, @Query(new ZodValidationPipe(ListRequestsQuery)) q: ListRequestsQuery) {
    return this.requests.list(ctx, q);
  }

  @Get(":id")
  getOne(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.requests.getOne(ctx, id);
  }

  /** Anyone who can see the folder may ask for a copy, a consultation or a loan. */
  @Post()
  create(@Ctx() ctx: RequestContext, @Body(new ZodValidationPipe(CreateRequestDto)) dto: CreateRequestDto) {
    return this.requests.create(ctx, dto);
  }

  @Roles("admin")
  @Post("restitution")
  createRestitution(@Ctx() ctx: RequestContext, @Body(new ZodValidationPipe(CreateRestitutionDto)) dto: CreateRestitutionDto) {
    return this.requests.createRestitution(ctx, dto);
  }

  @CanWrite()
  @Post(":id/approve")
  approve(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.requests.approve(ctx, id);
  }

  @CanWrite()
  @Post(":id/reject")
  reject(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(RejectRequestDto)) dto: RejectRequestDto) {
    return this.requests.reject(ctx, id, dto);
  }

  @CanWrite()
  @Post(":id/deliver")
  deliver(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.requests.deliver(ctx, id);
  }

  @CanWrite()
  @Post(":id/return")
  giveBack(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.requests.giveBack(ctx, id);
  }

  @Post(":id/cancel")
  cancel(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.requests.cancel(ctx, id);
  }
}
