import { Global, Module } from "@nestjs/common";
import { HistoryService } from "./history.service";

/**
 * Global: any module can inject HistoryService to write events.
 * No routes here: reading a history needs an organisation check, so each module exposes its own
 * (GET /documents/:id for a folder, GET /nodes/:id/history for a box).
 */
@Global()
@Module({ providers: [HistoryService], exports: [HistoryService] })
export class HistoryModule {}
