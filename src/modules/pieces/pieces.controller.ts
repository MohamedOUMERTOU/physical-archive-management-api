import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { CanWrite } from "../../common/auth/decorators";
import { ZodValidationPipe } from "../../common/http/zod-validation.pipe";
import { Ctx, RequestContext } from "../../common/http/request-context.decorator";
import { AddPieceDto, FilePieceDto, ReceivePieceDto, WithdrawPieceDto } from "./pieces.dto";
import { PiecesService } from "./pieces.service";

@Controller()
export class PiecesController {
  constructor(private readonly pieces: PiecesService) {}

  @Get("pieces/pending")
  pending(@Ctx() ctx: RequestContext) {
    return this.pieces.pending(ctx);
  }

  @CanWrite()
  @Post("documents/:id/pieces")
  add(@Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(AddPieceDto)) dto: AddPieceDto) {
    return this.pieces.add(ctx, id, dto);
  }

  @CanWrite()
  @Post("documents/:id/pieces/:pieceId/receive")
  receive(
    @Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string, @Param("pieceId", ParseUUIDPipe) pieceId: string,
    @Body(new ZodValidationPipe(ReceivePieceDto)) dto: ReceivePieceDto,
  ) {
    return this.pieces.receive(ctx, id, pieceId, dto);
  }

  @CanWrite()
  @Post("documents/:id/pieces/:pieceId/file")
  file(
    @Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string, @Param("pieceId", ParseUUIDPipe) pieceId: string,
    @Body(new ZodValidationPipe(FilePieceDto)) dto: FilePieceDto,
  ) {
    return this.pieces.file(ctx, id, pieceId, dto);
  }

  @CanWrite()
  @Post("documents/:id/pieces/:pieceId/withdraw")
  withdraw(
    @Ctx() ctx: RequestContext, @Param("id", ParseUUIDPipe) id: string, @Param("pieceId", ParseUUIDPipe) pieceId: string,
    @Body(new ZodValidationPipe(WithdrawPieceDto)) dto: WithdrawPieceDto,
  ) {
    return this.pieces.withdraw(ctx, id, pieceId, dto);
  }
}
