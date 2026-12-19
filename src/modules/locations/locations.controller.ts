import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { CanWrite, Roles } from "../../common/auth/decorators";
import { ZodValidationPipe } from "../../common/http/zod-validation.pipe";
import { Ctx, RequestContext } from "../../common/http/request-context.decorator";
import { CreateLevelTypeDto, CreateNodeDto, MoveNodeDto } from "./locations.dto";
import { LocationsService } from "./locations.service";

@Controller()
export class LocationsController {
  constructor(private readonly locations: LocationsService) {}

  @Get("level-types")
  listLevelTypes(@Ctx() ctx: RequestContext) {
    return this.locations.listLevelTypes(ctx);
  }

  @Roles("admin")
  @Post("level-types")
  createLevelType(@Ctx() ctx: RequestContext, @Body(new ZodValidationPipe(CreateLevelTypeDto)) dto: CreateLevelTypeDto) {
    return this.locations.createLevelType(ctx, dto);
  }

  @Get("nodes/tree")
  tree(@Ctx() ctx: RequestContext) {
    return this.locations.tree(ctx);
  }

  @CanWrite()
  @Post("nodes")
  createNode(@Ctx() ctx: RequestContext, @Body(new ZodValidationPipe(CreateNodeDto)) dto: CreateNodeDto) {
    return this.locations.createNode(ctx, dto);
  }

  @CanWrite()
  @Post("nodes/:id/move")
  move(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(MoveNodeDto)) dto: MoveNodeDto) {
    return this.locations.move(ctx, id, dto);
  }

  @CanWrite()
  @Get("nodes/:id/history")
  history(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.locations.nodeHistory(ctx, id);
  }

  @Get("scan/:qrCode")
  scan(@Ctx() ctx: RequestContext, @Param("qrCode") qrCode: string) {
    return this.locations.scan(ctx, qrCode);
  }
}
