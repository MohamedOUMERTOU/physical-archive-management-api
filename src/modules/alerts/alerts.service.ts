import { Inject, Injectable } from "@nestjs/common";
import { and, asc, count, eq, gte, inArray, lt, lte, min, notInArray, or, SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { DB, Db } from "../../database/database.module";
import {
  destructionBatches, destructionItems, documentRequests, documents, organisations, retentionRules, users,
} from "../../database/schema";
import { RequestContext } from "../../common/http/request-context.decorator";
import { TenancyService } from "../tenancy/tenancy.service";

const DAY = 86_400_000;
/** A loan is "due soon" within this many days of its return date. */
export const DUE_SOON_DAYS = 3;

/**
 * What needs someone's attention now, computed on each call (nothing stored):
 * loans overdue or due soon, folders past their retention end not yet in a batch,
 * requests and destruction batches waiting for a step.
 * A viewer only sees the loans they asked for; the others see everything in the companies they can open.
 */
@Injectable()
export class AlertsService {
  constructor(@Inject(DB) private readonly db: Db, private readonly tenancy: TenancyService) {}

  async list(ctx: RequestContext) {
    const allowed = await this.tenancy.accessibleOrganisationIds(ctx);
    const empty = { overdueLoans: [], dueSoonLoans: [], retention: [], pendingRequests: [], batches: [], total: 0, dueSoonDays: DUE_SOON_DAYS };
    if (allowed && !allowed.length) return empty;
    const now = new Date();
    const orgFilter = (col: Parameters<typeof inArray>[0]) => (allowed ? [inArray(col, allowed)] : []);
    const viewer = ctx.role === "viewer";
    const requester = alias(users, "requester");

    // ---- loans out: overdue, or due within DUE_SOON_DAYS ----
    const loanWhere: SQL[] = [
      eq(documentRequests.tenantId, ctx.tenantId), eq(documentRequests.type, "loan"), eq(documentRequests.status, "delivered"),
      lt(documentRequests.dueAt, new Date(now.getTime() + DUE_SOON_DAYS * DAY)), ...orgFilter(documents.organisationId),
    ];
    if (viewer) loanWhere.push(eq(documentRequests.requestedBy, ctx.userId));
    const loans = await this.db.select({
      requestId: documentRequests.id, documentId: documents.id, cote: documents.cote, title: documents.title,
      dueAt: documentRequests.dueAt, requestedByName: requester.fullName, organisationName: organisations.name,
    }).from(documentRequests)
      .innerJoin(documents, eq(documents.id, documentRequests.documentId))
      .innerJoin(organisations, eq(organisations.id, documents.organisationId))
      .leftJoin(requester, eq(requester.id, documentRequests.requestedBy))
      .where(and(...loanWhere)).orderBy(asc(documentRequests.dueAt));
    const overdueLoans = loans.filter((l) => l.dueAt && l.dueAt < now);
    const dueSoonLoans = loans.filter((l) => l.dueAt && l.dueAt >= now);
    if (viewer) return { ...empty, overdueLoans, dueSoonLoans, total: overdueLoans.length + dueSoonLoans.length };

    // ---- folders past their retention end, not frozen, not kept forever, not already in an open batch ----
    const inOpenBatch = this.db.select({ id: destructionItems.documentId }).from(destructionItems)
      .innerJoin(destructionBatches, eq(destructionBatches.id, destructionItems.batchId))
      .where(and(eq(destructionItems.tenantId, ctx.tenantId), inArray(destructionBatches.status, ["proposed", "approved_internal", "approved_client"]),
        eq(destructionItems.excluded, false)));
    const keptForever = this.db.select({ id: retentionRules.documentTypeId }).from(retentionRules)
      .where(and(eq(retentionRules.tenantId, ctx.tenantId), eq(retentionRules.finalAction, "keep_forever")));
    const retention = await this.db.select({
      organisationId: organisations.id, organisationName: organisations.name, count: count(), oldest: min(documents.retentionUntil),
    }).from(documents)
      .innerJoin(organisations, eq(organisations.id, documents.organisationId))
      .where(and(
        eq(documents.tenantId, ctx.tenantId), eq(documents.status, "in_place"), eq(documents.legalHold, false),
        lte(documents.retentionUntil, now), notInArray(documents.id, inOpenBatch), notInArray(documents.documentTypeId, keptForever),
        eq(organisations.status, "active"), ...orgFilter(documents.organisationId),
      ))
      .groupBy(organisations.id, organisations.name).orderBy(asc(organisations.name));

    // ---- requests waiting for approval (folder requests and restitutions) ----
    const pendingRequests = await this.db.select({
      requestId: documentRequests.id, type: documentRequests.type, documentId: documents.id, cote: documents.cote,
      requestedAt: documentRequests.requestedAt, requestedByName: requester.fullName,
    }).from(documentRequests)
      .leftJoin(documents, eq(documents.id, documentRequests.documentId))
      .leftJoin(requester, eq(requester.id, documentRequests.requestedBy))
      .where(and(
        eq(documentRequests.tenantId, ctx.tenantId), eq(documentRequests.status, "pending"),
        ...(allowed ? [or(inArray(documents.organisationId, allowed), inArray(documentRequests.organisationId, allowed))!] : []),
      ))
      .orderBy(asc(documentRequests.requestedAt));

    // ---- destruction batches waiting for their next step ----
    const batchRows = await this.db.select({
      batchId: destructionBatches.id, status: destructionBatches.status, proposedAt: destructionBatches.proposedAt,
      organisationName: organisations.name,
    }).from(destructionBatches)
      .innerJoin(organisations, eq(organisations.id, destructionBatches.organisationId))
      .where(and(eq(destructionBatches.tenantId, ctx.tenantId), inArray(destructionBatches.status, ["proposed", "approved_internal", "approved_client"]),
        ...orgFilter(destructionBatches.organisationId)))
      .orderBy(asc(destructionBatches.proposedAt));
    const sizes = batchRows.length
      ? await this.db.select({ batchId: destructionItems.batchId, count: count() }).from(destructionItems)
        .where(and(inArray(destructionItems.batchId, batchRows.map((b) => b.batchId)), eq(destructionItems.excluded, false)))
        .groupBy(destructionItems.batchId)
      : [];
    const size = new Map(sizes.map((s) => [s.batchId, s.count]));
    const batches = batchRows.map((b) => ({ ...b, count: size.get(b.batchId) ?? 0 }));

    return {
      overdueLoans, dueSoonLoans, retention, pendingRequests, batches, dueSoonDays: DUE_SOON_DAYS,
      total: overdueLoans.length + dueSoonLoans.length + retention.length + pendingRequests.length + batches.length,
    };
  }
}
