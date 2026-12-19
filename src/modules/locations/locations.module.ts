import { Module } from "@nestjs/common";
import { TenancyModule } from "../tenancy/tenancy.module";
import { LocationsController } from "./locations.controller";
import { LocationsService } from "./locations.service";

/** The physical archive: rooms, shelves, boxes, bureau d'ordre, QR scan. */
@Module({
  imports: [TenancyModule],
  controllers: [LocationsController],
  providers: [LocationsService],
  exports: [LocationsService],
})
export class LocationsModule {}
