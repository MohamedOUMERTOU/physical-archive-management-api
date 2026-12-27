import { Body, Controller, HttpCode, Get, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { CanWrite, Roles } from "../../common/auth/decorators";
import { ZodValidationPipe } from "../../common/http/zod-validation.pipe";
import { Ctx, RequestContext } from "../../common/http/request-context.decorator";
import { CreateDocumentDto, ImportDocumentsDto, LegalHoldDto, ListDocumentsQuery, MoveDocumentDto } from "./documents.dto";
import { DocumentsService } from "./documents.service";
import { DocumentsImportService } from "./documents-import.service";

@Controller("documents")
export class DocumentsController {
  constructor(private readonly documents: DocumentsService, private readonly importer: DocumentsImportService) {}

  @Get()
  list(@Ctx() ctx: RequestContext, @Query(new ZodValidationPipe(ListDocumentsQuery)) q: ListDocumentsQuery) {
    return this.documents.list(ctx, q);
  }

  @Get(":id")
  card(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.documents.card(ctx, id);
  }

  @CanWrite()
  @Post()
  create(@Ctx() ctx: RequestContext, @Body(new ZodValidationPipe(CreateDocumentDto)) dto: CreateDocumentDto) {
    return this.documents.create(ctx, dto);
  }

  /** Bulk creation from a spreadsheet: checks every row (dryRun) or creates them all. */
  @CanWrite()
  @Post("import")
  @HttpCode(200)
  import(@Ctx() ctx: RequestContext, @Body(new ZodValidationPipe(ImportDocumentsDto)) dto: ImportDocumentsDto) {
    return this.importer.import(ctx, dto);
  }

  @CanWrite()
  @Post(":id/move")
  move(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(MoveDocumentDto)) dto: MoveDocumentDto) {
    return this.documents.move(ctx, id, dto);
  }

  @Roles("admin")
  @Post(":id/legal-hold")
  legalHold(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(LegalHoldDto)) dto: LegalHoldDto) {
    return this.documents.setLegalHold(ctx, id, dto);
  }
}
