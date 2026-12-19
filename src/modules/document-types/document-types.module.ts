import { Module } from "@nestjs/common";
import { CompletenessService } from "../documents/completeness.service";
import { DocumentTypesController } from "./document-types.controller";
import { DocumentTypesService } from "./document-types.service";

/**
 * Client-defined folder types: custom metadata fields, expected pieces, retention.
 * Also provides CompletenessService (the "folder complete" rule): changing a type's pieces needs it,
 * and DocumentsModule, which imports this module, gets it from here.
 */
@Module({
  controllers: [DocumentTypesController],
  providers: [DocumentTypesService, CompletenessService],
  exports: [DocumentTypesService, CompletenessService],
})
export class DocumentTypesModule {}
