import { Module } from "@nestjs/common";
import { DatabaseModule } from "./database/database.module";
import { AuthModule } from "./modules/auth/auth.module";
import { HistoryModule } from "./modules/history/history.module";
import { TenancyModule } from "./modules/tenancy/tenancy.module";
import { LocationsModule } from "./modules/locations/locations.module";
import { DocumentTypesModule } from "./modules/document-types/document-types.module";
import { DocumentsModule } from "./modules/documents/documents.module";
import { PiecesModule } from "./modules/pieces/pieces.module";
import { ClassificationModule } from "./modules/classification/classification.module";
import { RequestsModule } from "./modules/requests/requests.module";
import { DestructionModule } from "./modules/destruction/destruction.module";
import { IncidentsModule } from "./modules/incidents/incidents.module";
import { InventoryModule } from "./modules/inventory/inventory.module";
import { SearchModule } from "./modules/search/search.module";
import { AlertsModule } from "./modules/alerts/alerts.module";

@Module({
  imports: [
    DatabaseModule,      // infrastructure
    AuthModule,          // login + global guard on every route
    HistoryModule,       // cross-cutting: every change writes an event
    TenancyModule,       // who: tenants, organisations, users, access
    LocationsModule,     // where: rooms, shelves, boxes, scan
    DocumentTypesModule, // what kind: fields, expected pieces, retention
    DocumentsModule,     // the folders
    PiecesModule,        // what is inside the folders
    ClassificationModule, // plan de classement per organisation
    RequestsModule,      // copy, consultation, loan, transfer, restitution
    DestructionModule,   // end of retention, double approval, procès-verbal
    IncidentsModule,     // lost or damaged boxes and folders
    InventoryModule,     // récolement
    SearchModule,        // global search (header)
    AlertsModule,        // alerts (header bell)
  ],
})
export class AppModule {}
