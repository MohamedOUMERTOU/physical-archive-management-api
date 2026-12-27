import { Inject, Injectable } from "@nestjs/common";
import { SQL, and, asc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { DB, Db } from "../../database/database.module";
import { documents, levelTypes, nodes } from "../../database/schema";
import { RequestContext } from "../../common/http/request-context.decorator";
import { TenancyService } from "../tenancy/tenancy.service";

const LIMIT = 8;
const likeOf = (word: string) => `%${word.replace(/[\\%_]/g, (c) => "\\" + c)}%`;

/**
 * Global search behind the header box: one query, places and folders together.
 * A QR code or a cote typed exactly comes first, so a scanner in the header jumps straight to the box.
 * Places are visible to everyone in the tenant (as on the room plan); folders only in accessible organisations.
 */
@Injectable()
export class SearchService {
  constructor(@Inject(DB) private readonly db: Db, private readonly tenancy: TenancyService) {}

  async search(ctx: RequestContext, raw: string) {
    const q = raw.trim();
    if (q.length < 2) return { query: q, places: [], folders: [] };
    const words = q.split(/\s+/).filter(Boolean).slice(0, 6);

    const placeWhere: SQL[] = [eq(nodes.tenantId, ctx.tenantId)];
    for (const w of words) placeWhere.push(or(ilike(nodes.cote, likeOf(w)), ilike(nodes.label, likeOf(w)), ilike(nodes.qrCode, likeOf(w)))!);
    const exactPlace = sql`case when lower(${nodes.qrCode}) = lower(${q}) or lower(${nodes.cote}) = lower(${q}) then 0 else 1 end`;
    const places = await this.db.select({
      id: nodes.id, cote: nodes.cote, label: nodes.label, qrCode: nodes.qrCode, kind: nodes.kind, status: nodes.status,
      organisationId: nodes.organisationId, level: levelTypes.name, holdsFolders: levelTypes.canHoldDocuments,
    }).from(nodes).innerJoin(levelTypes, eq(levelTypes.id, nodes.levelTypeId))
      .where(and(...placeWhere)).orderBy(exactPlace, asc(nodes.cote)).limit(LIMIT);

    const allowed = await this.tenancy.accessibleOrganisationIds(ctx);
    let folders: { id: string; cote: string; title: string | null; series: string | null; number: number | null; organisationId: string; status: string; nodeId: string }[] = [];
    if (!allowed || allowed.length) {
      const folderWhere: SQL[] = [eq(documents.tenantId, ctx.tenantId)];
      if (allowed) folderWhere.push(inArray(documents.organisationId, allowed));
      for (const w of words) {
        folderWhere.push(or(
          ilike(documents.cote, likeOf(w)), ilike(documents.title, likeOf(w)), ilike(documents.series, likeOf(w)),
          sql`${documents.metadata}::text ilike ${likeOf(w)}`, sql`${documents.number}::text = ${w}`,
        )!);
      }
      const exactFolder = sql`case when lower(${documents.cote}) = lower(${q}) then 0 else 1 end`;
      folders = await this.db.select({
        id: documents.id, cote: documents.cote, title: documents.title, series: documents.series, number: documents.number,
        organisationId: documents.organisationId, status: documents.status, nodeId: documents.nodeId,
      }).from(documents).where(and(...folderWhere)).orderBy(exactFolder, asc(documents.cote)).limit(LIMIT);
    }
    return { query: q, places, folders };
  }
}
