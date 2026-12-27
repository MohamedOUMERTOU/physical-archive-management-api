import { Body, Controller, HttpCode, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { CanWrite, Roles } from "../../common/auth/decorators";
import { ZodValidationPipe } from "../../common/http/zod-validation.pipe";
import { Ctx, RequestContext } from "../../common/http/request-context.decorator";
import { CreateLevelTypeDto, CreateNodeDto, ImportNodesDto, MoveNodeDto, UpdateLevelTypeDto, UpdateNodeDto } from "./locations.dto";
import { LocationsService } from "./locations.service";
import { LocationsImportService } from "./locations-import.service";

@Controller()
export class LocationsController {
  constructor(private readonly locations: LocationsService, private readonly importer: LocationsImportService) {}

  @Get("level-types")
  listLevelTypes(@Ctx() ctx: RequestContext) {
    return this.locations.listLevelTypes(ctx);
  }

  @Roles("admin")
  @Post("level-types")
  createLevelType(@Ctx() ctx: RequestContext, @Body(new ZodValidationPipe(CreateLevelTypeDto)) dto: CreateLevelTypeDto) {
    return this.locations.createLevelType(ctx, dto);
  }

  @Roles("admin")
  @Patch("level-types/:id")
  updateLevelType(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(UpdateLevelTypeDto)) dto: UpdateLevelTypeDto) {
    return this.locations.updateLevelType(ctx, id, dto);
  }

  @Roles("admin")
  @Delete("level-types/:id")
  deleteLevelType(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.locations.deleteLevelType(ctx, id);
  }

  @Get("nodes/tree")
  tree(@Ctx() ctx: RequestContext) {
    return this.locations.tree(ctx);
  }

  /** Bulk creation of boxes (or places) from a spreadsheet: dryRun checks, otherwise creates them all. */
  @CanWrite()
  @Post("nodes/import")
  @HttpCode(200)
  importNodes(@Ctx() ctx: RequestContext, @Body(new ZodValidationPipe(ImportNodesDto)) dto: ImportNodesDto) {
    return this.importer.import(ctx, dto);
  }

  @CanWrite()
  @Post("nodes")
  createNode(@Ctx() ctx: RequestContext, @Body(new ZodValidationPipe(CreateNodeDto)) dto: CreateNodeDto) {
    return this.locations.createNode(ctx, dto);
  }

  @CanWrite()
  @Patch("nodes/:id")
  updateNode(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(UpdateNodeDto)) dto: UpdateNodeDto) {
    return this.locations.updateNode(ctx, id, dto);
  }

  @CanWrite()
  @Delete("nodes/:id")
  deleteNode(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.locations.deleteNode(ctx, id);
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
