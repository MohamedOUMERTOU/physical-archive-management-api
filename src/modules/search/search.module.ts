import { Module } from "@nestjs/common";
import { TenancyModule } from "../tenancy/tenancy.module";
import { SearchController } from "./search.controller";
import { SearchService } from "./search.service";

/** Global search (header box): places and folders in one query. */
@Module({ imports: [TenancyModule], controllers: [SearchController], providers: [SearchService] })
export class SearchModule {}
