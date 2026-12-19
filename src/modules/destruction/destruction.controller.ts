import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { Roles } from "../../common/auth/decorators";
import { ZodValidationPipe } from "../../common/http/zod-validation.pipe";
import { Ctx, RequestContext } from "../../common/http/request-context.decorator";
import { ClientApprovalDto, ExcludeItemDto, ExecuteBatchDto, ListBatchesQuery, ProposeBatchDto } from "./destruction.dto";
import { DestructionService } from "./destruction.service";

@Controller("destruction-batches")
export class DestructionController {
  constructor(private readonly destruction: DestructionService) {}

  @Get()
  list(@Ctx() ctx: RequestContext, @Query(new ZodValidationPipe(ListBatchesQuery)) q: ListBatchesQuery) {
    return this.destruction.list(ctx, q);
  }

  @Get(":id")
  getOne(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.destruction.getOne(ctx, id);
  }

  @Roles("admin", "archivist")
  @Post()
  propose(@Ctx() ctx: RequestContext, @Body(new ZodValidationPipe(ProposeBatchDto)) dto: ProposeBatchDto) {
    return this.destruction.propose(ctx, dto);
  }

  @Roles("admin", "archivist")
  @Post(":id/items/:itemId/exclude")
  exclude(
    @Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string, @Param("itemId", ParseUUIDPipe) itemId: string,
    @Body(new ZodValidationPipe(ExcludeItemDto)) dto: ExcludeItemDto,
  ) {
    return this.destruction.exclude(ctx, id, itemId, dto);
  }

  /** Only an admin of the firm validates a destruction. */
  @Roles("admin")
  @Post(":id/approve")
  approveInternal(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.destruction.approveInternal(ctx, id);
  }

  @Roles("admin")
  @Post(":id/client-approval")
  approveClient(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(ClientApprovalDto)) dto: ClientApprovalDto) {
    return this.destruction.approveClient(ctx, id, dto);
  }

  @Roles("admin")
  @Post(":id/execute")
  execute(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(ExecuteBatchDto)) dto: ExecuteBatchDto) {
    return this.destruction.execute(ctx, id, dto);
  }

  @Roles("admin")
  @Post(":id/cancel")
  cancel(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.destruction.cancel(ctx, id);
  }
}
