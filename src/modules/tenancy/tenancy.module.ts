import { Module } from "@nestjs/common";
import { TenancyController } from "./tenancy.controller";
import { TenancyService } from "./tenancy.service";

/** Customers (tenants), their organisations, users and access rights. */
@Module({ controllers: [TenancyController], providers: [TenancyService], exports: [TenancyService] })
export class TenancyModule {}
