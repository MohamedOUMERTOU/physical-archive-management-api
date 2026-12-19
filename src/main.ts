import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { env } from "./config/env";
import { AppModule } from "./app.module";
import { DatabaseErrorFilter } from "./common/http/database-error.filter";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalFilters(new DatabaseErrorFilter());
  app.enableCors();
  await app.listen(env.PORT);
  console.log(`Archive API on http://localhost:${env.PORT}`);
}
bootstrap();
