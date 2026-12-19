import { Module } from "@nestjs/common";
import { TenancyModule } from "../tenancy/tenancy.module";
import { DestructionController } from "./destruction.controller";
import { DestructionService } from "./destruction.service";

/** End-of-retention destruction batches with double approval and procès-verbal. */
@Module({ imports: [TenancyModule], controllers: [DestructionController], providers: [DestructionService] })
export class DestructionModule {}
