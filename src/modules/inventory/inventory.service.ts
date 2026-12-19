import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, eq, inArray, isNull, or, SQL } from "drizzle-orm";
import { DB, Db } from "../../database/database.module";
import { documents, inventoryChecks, nodes } from "../../database/schema";
import { RequestContext } from "../../common/http/request-context.decorator";
import { IncidentsService } from "../incidents/incidents.service";
import { TenancyService } from "../tenancy/tenancy.service";
import { BoxCheckDto, CampaignQuery, ShelfCheckDto } from "./inventory.dto";

type Result = "found" | "misplaced" | "missing" | "unexpected";

/**
 * Récolement: compare what the system says with what is really on the shelves.
 *   found       expected here and seen
 *   missing     expected here, not seen          → status lost/missing + incident opened
 *   misplaced   seen here, but belongs elsewhere → reported, nothing moved automatically
 *   unexpected  seen here, unknown to the system → reported
 * Something marked lost or missing that is seen again in its right place is put back in service.
 *
 * A non-admin only checks the organisations they have "write" access to. Boxes and folders of other
 * organisations are not marked missing; if seen in the wrong place they are recorded as misplaced
 * (for the admin's report) but the answer only counts them (outOfScope), without cote or code.
 */
@Injectable()
export class InventoryService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly incidents: IncidentsService,
    private readonly tenancy: TenancyService,
  ) {}

  /** true when the caller may check this organisation's archives. null organisation = shared place. */
  private async scope(ctx: RequestContext) {
    const allowed = await this.tenancy.accessibleOrganisationIds(ctx, "write");
    return (organisationId: string | null) => !allowed || !organisationId || allowed.includes(organisationId);
  }

  async checkShelf(ctx: RequestContext, dto: ShelfCheckDto) {
    const [shelf] = await this.db.select().from(nodes).where(and(eq(nodes.tenantId, ctx.tenantId), eq(nodes.id, dto.shelfId)));
    if (!shelf) throw new NotFoundException("Shelf not found");
    const inScope = await this.scope(ctx);
    if (!inScope(shelf.organisationId)) throw new NotFoundException("Shelf not found");
    const expected = (await this.db.select().from(nodes).where(and(
      eq(nodes.tenantId, ctx.tenantId), eq(nodes.parentId, shelf.id), inArray(nodes.status, ["active", "lost"]),
    ))).filter((b) => inScope(b.organisationId));
    const expectedQr = new Set(expected.flatMap((b) => (b.qrCode ? [b.qrCode] : [])));
    const scanned = new Set(dto.scannedBoxQrs);
    const others = scanned.size
      ? await this.db.select().from(nodes).where(and(eq(nodes.tenantId, ctx.tenantId), inArray(nodes.qrCode, [...scanned])))
      : [];

    return this.db.transaction(async (tx) => {
      const lines: { result: Result; cote: string | null; code: string }[] = [];
      let outOfScope = 0;
      const write = async (result: Result, nodeId: string, code: string, note?: string) => {
        const [check] = await tx.insert(inventoryChecks).values({
          tenantId: ctx.tenantId, campaign: dto.campaign, nodeId, scannedCode: code, result, checkedBy: ctx.userId, note,
        }).returning();
        return check;
      };

      for (const box of expected.filter((b) => b.qrCode)) {
        if (scanned.has(box.qrCode!)) {
          await write("found", box.id, box.qrCode!);
          if (box.status === "lost") await this.incidents.resolveOpenFor(tx, ctx, { nodeId: box.id }, `Found on ${shelf.cote} during "${dto.campaign}"`);
          lines.push({ result: "found", cote: box.cote, code: box.qrCode! });
        } else {
          const check = await write("missing", box.id, box.qrCode!);
          if (box.status === "active") {
            await this.incidents.open(tx, ctx, {
              type: "lost", nodeId: box.id, inventoryCheckId: check.id,
              description: `Box ${box.cote} not found on ${shelf.cote} during "${dto.campaign}"`,
            });
          }
          lines.push({ result: "missing", cote: box.cote, code: box.qrCode! });
        }
      }
      for (const qr of scanned) {
        if (expectedQr.has(qr)) continue;
        const known = others.find((b) => b.qrCode === qr);
        if (known && !inScope(known.organisationId)) {
          // Not the caller's organisation: in its right place, nothing to say; elsewhere, record it for the admin.
          if (known.parentId !== shelf.id) await write("misplaced", known.id, qr, `Seen on ${shelf.cote}, registered under another shelf`);
          outOfScope++;
        } else if (known) {
          await write("misplaced", known.id, qr, `Seen on ${shelf.cote}, registered under another shelf`);
          lines.push({ result: "misplaced", cote: known.cote, code: qr });
        } else {
          await write("unexpected", shelf.id, qr, "QR unknown to the system");
          lines.push({ result: "unexpected", cote: null, code: qr });
        }
      }
      return summarise(shelf.cote, lines, outOfScope);
    });
  }

  async checkBox(ctx: RequestContext, dto: BoxCheckDto) {
    const [box] = await this.db.select().from(nodes).where(and(eq(nodes.tenantId, ctx.tenantId), eq(nodes.qrCode, dto.boxQr)));
    if (!box) throw new NotFoundException("No box with this QR code");
    if (box.organisationId) await this.tenancy.assertOrganisationAccess(ctx, box.organisationId, "write");
    if (box.status !== "active") throw new BadRequestException(`Box ${box.cote} is ${box.status}`);
    const inScope = await this.scope(ctx);
    // Folders on loan are expected to be away: they are not counted as missing.
    const expected = await this.db.select().from(documents).where(and(
      eq(documents.tenantId, ctx.tenantId), eq(documents.nodeId, box.id), inArray(documents.status, ["in_place", "missing"]),
    ));
    const found = new Set(dto.foundCotes);
    const expectedCotes = new Set(expected.map((d) => d.cote));
    const others = found.size
      ? await this.db.select().from(documents).where(and(eq(documents.tenantId, ctx.tenantId), inArray(documents.cote, [...found])))
      : [];

    return this.db.transaction(async (tx) => {
      const lines: { result: Result; cote: string | null; code: string }[] = [];
      let outOfScope = 0;
      const write = async (result: Result, code: string, documentId?: string, note?: string) => {
        const [check] = await tx.insert(inventoryChecks).values({
          tenantId: ctx.tenantId, campaign: dto.campaign, nodeId: box.id, documentId, scannedCode: code, result, checkedBy: ctx.userId, note,
        }).returning();
        return check;
      };

      for (const doc of expected) {
        if (found.has(doc.cote)) {
          await write("found", doc.cote, doc.id);
          if (doc.status === "missing") await this.incidents.resolveOpenFor(tx, ctx, { documentId: doc.id }, `Found in ${box.cote} during "${dto.campaign}"`);
          lines.push({ result: "found", cote: doc.cote, code: doc.cote });
        } else {
          const check = await write("missing", doc.cote, doc.id);
          if (doc.status === "in_place") {
            await this.incidents.open(tx, ctx, {
              type: "lost", documentId: doc.id, inventoryCheckId: check.id,
              description: `Folder ${doc.cote} not found in ${box.cote} during "${dto.campaign}"`,
            });
          }
          lines.push({ result: "missing", cote: doc.cote, code: doc.cote });
        }
      }
      for (const cote of found) {
        if (expectedCotes.has(cote)) continue;
        const known = others.find((d) => d.cote === cote);
        if (known && !inScope(known.organisationId)) {
          await write("misplaced", cote, known.id, `Seen in ${box.cote}, registered in another box`);
          outOfScope++;
        } else if (known) {
          await write("misplaced", cote, known.id, `Seen in ${box.cote}, registered in another box`);
          lines.push({ result: "misplaced", cote, code: cote });
        } else {
          await write("unexpected", cote, undefined, "Cote unknown to the system");
          lines.push({ result: "unexpected", cote, code: cote });
        }
      }
      return summarise(box.cote, lines, outOfScope);
    });
  }

  /** Totals and every line of a campaign: the récolement report. */
  /** A non-admin only sees the lines on places and folders of the organisations they can read. */
  async campaign(ctx: RequestContext, q: CampaignQuery) {
    const where: SQL[] = [eq(inventoryChecks.tenantId, ctx.tenantId), eq(inventoryChecks.campaign, q.campaign)];
    const allowed = await this.tenancy.accessibleOrganisationIds(ctx);
    if (allowed) {
      const ids = allowed.length ? allowed : ["00000000-0000-0000-0000-000000000000"];
      where.push(
        or(isNull(nodes.organisationId), inArray(nodes.organisationId, ids))!,
        or(isNull(inventoryChecks.documentId), inArray(documents.organisationId, ids))!,
      );
    }
    const lines = await this.db.select({
      result: inventoryChecks.result, place: nodes.cote, scannedCode: inventoryChecks.scannedCode,
      note: inventoryChecks.note, checkedAt: inventoryChecks.checkedAt,
    }).from(inventoryChecks)
      .innerJoin(nodes, eq(nodes.id, inventoryChecks.nodeId))
      .leftJoin(documents, eq(documents.id, inventoryChecks.documentId))
      .where(and(...where)).orderBy(asc(inventoryChecks.checkedAt));
    const totals: Partial<Record<Result, number>> = {};
    for (const l of lines) totals[l.result] = (totals[l.result] ?? 0) + 1;
    return { campaign: q.campaign, totals, lines };
  }
}

function summarise(place: string, lines: { result: Result; cote: string | null; code: string }[], outOfScope: number) {
  const totals = { found: 0, missing: 0, misplaced: 0, unexpected: 0 };
  for (const l of lines) totals[l.result]++;
  return { place, totals, outOfScope, lines };
}
