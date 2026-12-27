import { Controller, Get, Query } from "@nestjs/common";
import { Ctx, RequestContext } from "../../common/http/request-context.decorator";
import { SearchService } from "./search.service";

@Controller("search")
export class SearchController {
  constructor(private readonly search: SearchService) {}

  /** GET /search?q=bennani → { places, folders }, 8 of each at most. */
  @Get()
  find(@Ctx() ctx: RequestContext, @Query("q") q = "") {
    return this.search.search(ctx, String(q).slice(0, 200));
  }
}
