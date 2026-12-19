import { Module } from "@nestjs/common";
import { TenancyModule } from "../tenancy/tenancy.module";
import { ClassificationController } from "./classification.controller";
import { ClassificationService } from "./classification.service";

/** Plan de classement per organisation. */
@Module({
  imports: [TenancyModule],
  controllers: [ClassificationController],
  providers: [ClassificationService],
  exports: [ClassificationService],
})
export class ClassificationModule {}
