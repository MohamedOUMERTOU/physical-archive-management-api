import { Body, Controller, Get, Post, Query } from "@nestjs/common";
import { CanWrite } from "../../common/auth/decorators";
import { ZodValidationPipe } from "../../common/http/zod-validation.pipe";
import { Ctx, RequestContext } from "../../common/http/request-context.decorator";
import { BoxCheckDto, CampaignQuery, ShelfCheckDto } from "./inventory.dto";
import { InventoryService } from "./inventory.service";

@CanWrite()
@Controller("inventory")
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Post("shelf-check")
  checkShelf(@Ctx() ctx: RequestContext, @Body(new ZodValidationPipe(ShelfCheckDto)) dto: ShelfCheckDto) {
    return this.inventory.checkShelf(ctx, dto);
  }

  @Post("box-check")
  checkBox(@Ctx() ctx: RequestContext, @Body(new ZodValidationPipe(BoxCheckDto)) dto: BoxCheckDto) {
    return this.inventory.checkBox(ctx, dto);
  }

  @Get("report")
  campaign(@Ctx() ctx: RequestContext, @Query(new ZodValidationPipe(CampaignQuery)) q: CampaignQuery) {
    return this.inventory.campaign(ctx, q);
  }
}
