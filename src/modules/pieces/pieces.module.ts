import { Module } from "@nestjs/common";
import { DocumentsModule } from "../documents/documents.module";
import { LocationsModule } from "../locations/locations.module";
import { TenancyModule } from "../tenancy/tenancy.module";
import { PiecesController } from "./pieces.controller";
import { PiecesService } from "./pieces.service";

/** Pieces of a folder: received at the bureau d'ordre, filed after scanning the box, withdrawn with a discharge. */
@Module({
  imports: [DocumentsModule, LocationsModule, TenancyModule],
  controllers: [PiecesController],
  providers: [PiecesService],
})
export class PiecesModule {}
