import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { CanWrite } from "../../common/auth/decorators";
import { ZodValidationPipe } from "../../common/http/zod-validation.pipe";
import { Ctx, RequestContext } from "../../common/http/request-context.decorator";
import { CreateIncidentDto, ListIncidentsQuery, ResolveIncidentDto } from "./incidents.dto";
import { IncidentsService } from "./incidents.service";

@CanWrite()
@Controller("incidents")
export class IncidentsController {
  constructor(private readonly incidents: IncidentsService) {}

  @Get()
  list(@Ctx() ctx: RequestContext, @Query(new ZodValidationPipe(ListIncidentsQuery)) q: ListIncidentsQuery) {
    return this.incidents.list(ctx, q);
  }

  @Get(":id")
  getOne(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.incidents.getOne(ctx, id);
  }

  @Post()
  create(@Ctx() ctx: RequestContext, @Body(new ZodValidationPipe(CreateIncidentDto)) dto: CreateIncidentDto) {
    return this.incidents.create(ctx, dto);
  }

  @Post(":id/investigate")
  investigate(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.incidents.investigate(ctx, id);
  }

  @Post(":id/notify-client")
  notifyClient(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.incidents.notifyClient(ctx, id);
  }

  @Post(":id/resolve")
  resolve(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(ResolveIncidentDto)) dto: ResolveIncidentDto) {
    return this.incidents.resolve(ctx, id, dto);
  }
}
