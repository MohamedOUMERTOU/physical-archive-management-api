import { Module } from "@nestjs/common";
import { ClassificationModule } from "../classification/classification.module";
import { DocumentTypesModule } from "../document-types/document-types.module";
import { LocationsModule } from "../locations/locations.module";
import { TenancyModule } from "../tenancy/tenancy.module";
import { DocumentsController } from "./documents.controller";
import { DocumentsService } from "./documents.service";
import { DocumentsImportService } from "./documents-import.service";

/** Folders: creation, folder card, moving a folder between boxes, legal hold. */
@Module({
  imports: [TenancyModule, LocationsModule, DocumentTypesModule, ClassificationModule],
  controllers: [DocumentsController],
  providers: [DocumentsService, DocumentsImportService],
  // CompletenessService comes from DocumentTypesModule; re-exported for the pieces module.
  exports: [DocumentsService, DocumentTypesModule],
})
export class DocumentsModule {}
