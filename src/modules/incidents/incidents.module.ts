import { Module } from "@nestjs/common";
import { TenancyModule } from "../tenancy/tenancy.module";
import { IncidentsController } from "./incidents.controller";
import { IncidentsService } from "./incidents.service";

/** Lost or damaged boxes and folders, followed until resolved. */
@Module({ imports: [TenancyModule], controllers: [IncidentsController], providers: [IncidentsService], exports: [IncidentsService] })
export class IncidentsModule {}
