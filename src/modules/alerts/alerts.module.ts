import { Module } from "@nestjs/common";
import { TenancyModule } from "../tenancy/tenancy.module";
import { AlertsController } from "./alerts.controller";
import { AlertsService } from "./alerts.service";

/** Alerts (header bell): computed on demand from requests, folders and destruction batches. */
@Module({ imports: [TenancyModule], controllers: [AlertsController], providers: [AlertsService] })
export class AlertsModule {}
