import { Module } from "@nestjs/common";
import { TenancyModule } from "../tenancy/tenancy.module";
import { IncidentsModule } from "../incidents/incidents.module";
import { InventoryController } from "./inventory.controller";
import { InventoryService } from "./inventory.service";

/** Récolement: shelf checks (box QRs) and box checks (folder cotes). Opens incidents for what is missing. */
@Module({ imports: [IncidentsModule, TenancyModule], controllers: [InventoryController], providers: [InventoryService] })
export class InventoryModule {}
