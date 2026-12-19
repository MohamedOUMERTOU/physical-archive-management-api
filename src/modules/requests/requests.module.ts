import { Module } from "@nestjs/common";
import { DocumentsModule } from "../documents/documents.module";
import { LocationsModule } from "../locations/locations.module";
import { TenancyModule } from "../tenancy/tenancy.module";
import { RequestsController } from "./requests.controller";
import { RequestsService } from "./requests.service";

/** Copy, on-site consultation, loan, transfer, and restitution of a whole organisation. */
@Module({
  imports: [DocumentsModule, LocationsModule, TenancyModule],
  controllers: [RequestsController],
  providers: [RequestsService],
})
export class RequestsModule {}
