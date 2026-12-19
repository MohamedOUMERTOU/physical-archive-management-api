import { Body, Controller, Get, Post, Query } from "@nestjs/common";
import { CanWrite } from "../../common/auth/decorators";
import { ZodValidationPipe } from "../../common/http/zod-validation.pipe";
import { Ctx, RequestContext } from "../../common/http/request-context.decorator";
import { CreateClassificationNodeDto, TreeQuery } from "./classification.dto";
import { ClassificationService } from "./classification.service";

@Controller("classification")
export class ClassificationController {
  constructor(private readonly classification: ClassificationService) {}

  @Get()
  tree(@Ctx() ctx: RequestContext, @Query(new ZodValidationPipe(TreeQuery)) q: TreeQuery) {
    return this.classification.tree(ctx, q);
  }

  @CanWrite()
  @Post()
  create(@Ctx() ctx: RequestContext, @Body(new ZodValidationPipe(CreateClassificationNodeDto)) dto: CreateClassificationNodeDto) {
    return this.classification.create(ctx, dto);
  }
}
