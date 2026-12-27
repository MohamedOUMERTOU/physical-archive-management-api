import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { Roles } from "../../common/auth/decorators";
import { ZodValidationPipe } from "../../common/http/zod-validation.pipe";
import { Ctx, RequestContext } from "../../common/http/request-context.decorator";
import { CreateDocumentTypeDto, UpdateDocumentTypeDto } from "./document-types.dto";
import { DocumentTypesService } from "./document-types.service";

@Controller("document-types")
export class DocumentTypesController {
  constructor(private readonly types: DocumentTypesService) {}

  @Get()
  list(@Ctx() ctx: RequestContext) {
    return this.types.list(ctx);
  }

  @Get(":id")
  get(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.types.getFull(ctx, id);
  }

  @Roles("admin")
  @Post()
  create(@Ctx() ctx: RequestContext, @Body(new ZodValidationPipe(CreateDocumentTypeDto)) dto: CreateDocumentTypeDto) {
    return this.types.create(ctx, dto);
  }

  @Roles("admin")
  @Patch(":id")
  update(
    @Ctx() ctx: RequestContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(UpdateDocumentTypeDto)) dto: UpdateDocumentTypeDto,
  ) {
    return this.types.update(ctx, id, dto);
  }

  @Roles("admin")
  @Delete(":id")
  remove(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.types.remove(ctx, id);
  }
}
