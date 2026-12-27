import { Controller, Get } from "@nestjs/common";
import { Ctx, RequestContext } from "../../common/http/request-context.decorator";
import { AlertsService } from "./alerts.service";

@Controller("alerts")
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  /** GET /alerts → loans overdue or due soon, folders to destroy, requests and batches waiting. */
  @Get()
  list(@Ctx() ctx: RequestContext) {
    return this.alerts.list(ctx);
  }
}
