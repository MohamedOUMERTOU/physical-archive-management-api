import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, desc, eq, inArray, isNull, or, SQL } from "drizzle-orm";
import { z } from "zod";
import { DB, Db, Tx } from "../../database/database.module";
import { documents, incidents, nodes } from "../../database/schema";
import { RequestContext } from "../../common/http/request-context.decorator";
import { HistoryService } from "../history/history.service";
import { TenancyService } from "../tenancy/tenancy.service";
import { CreateIncidentDto, IncidentType, ListIncidentsQuery, ResolveIncidentDto } from "./incidents.dto";

type Incident = typeof incidents.$inferSelect;
const OPEN: Incident["status"][] = ["open", "investigating"];

/**
 * A box or folder lost or damaged. It is never deleted: its status changes
 * (box: lost/damaged, folder: missing/damaged) and an incident follows it until resolved.
 */
@Injectable()
export class IncidentsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly tenancy: TenancyService,
    private readonly history: HistoryService,
  ) {}

  async create(ctx: RequestContext, dto: CreateIncidentDto) {
    const orgId = await this.targetOrganisation(ctx, dto.nodeId, dto.documentId);
    if (orgId) await this.tenancy.assertOrganisationAccess(ctx, orgId, "write");
    return this.db.transaction(async (tx) => {
      // Locked re-read of the target, then: nothing to report on what is gone or lent, and one open incident at a time.
      if (dto.nodeId) {
        const [box] = await tx.select().from(nodes).where(eq(nodes.id, dto.nodeId)).for("update");
        if (box.status === "restituted" || box.status === "destroyed") {
          throw new BadRequestException(`${box.cote} is ${box.status}: no incident can be reported on it`);
        }
      }
      if (dto.documentId) {
        const [doc] = await tx.select().from(documents).where(eq(documents.id, dto.documentId)).for("update");
        if (doc.status === "restituted" || doc.status === "destroyed" || doc.status === "on_loan") {
          throw new BadRequestException(`Folder ${doc.cote} is ${doc.status}: no incident can be reported on it`);
        }
      }
      const target = dto.nodeId ? eq(incidents.nodeId, dto.nodeId) : eq(incidents.documentId, dto.documentId!);
      const [already] = await tx.select({ id: incidents.id }).from(incidents)
        .where(and(eq(incidents.tenantId, ctx.tenantId), target, inArray(incidents.status, OPEN)));
      if (already) throw new BadRequestException("An incident is already open for this box or folder");
      return this.open(tx, ctx, dto);
    });
  }

  /** Opens an incident and flags the box or folder. Also used by the récolement. */
  async open(tx: Tx, ctx: RequestContext, dto: { type: z.infer<typeof IncidentType>; nodeId?: string; documentId?: string; description: string; inventoryCheckId?: string }) {
    const lost = dto.type === "lost";
    if (dto.nodeId) await tx.update(nodes).set({ status: lost ? "lost" : "damaged" }).where(eq(nodes.id, dto.nodeId));
    if (dto.documentId) await tx.update(documents).set({ status: lost ? "missing" : "damaged" }).where(eq(documents.id, dto.documentId));
    const [incident] = await tx.insert(incidents).values({ ...dto, tenantId: ctx.tenantId, reportedBy: ctx.userId }).returning();
    await this.history.record(tx, ctx, {
      nodeId: dto.nodeId, documentId: dto.documentId, action: "incident_reported",
      details: { incidentId: incident.id, type: dto.type },
    });
    return incident;
  }

  async list(ctx: RequestContext, q: ListIncidentsQuery) {
    const where: SQL[] = [eq(incidents.tenantId, ctx.tenantId)];
    if (q.status) where.push(eq(incidents.status, q.status));
    const allowed = await this.tenancy.accessibleOrganisationIds(ctx);
    if (allowed) {
      if (!allowed.length) return [];
      where.push(or(inArray(nodes.organisationId, allowed), inArray(documents.organisationId, allowed))!);
    }
    const rows = await this.db.select({ incident: incidents, boxCote: nodes.cote, documentCote: documents.cote }).from(incidents)
      .leftJoin(nodes, eq(nodes.id, incidents.nodeId))
      .leftJoin(documents, eq(documents.id, incidents.documentId))
      .where(and(...where)).orderBy(desc(incidents.reportedAt));
    return rows.map((r) => ({ ...r.incident, boxCote: r.boxCote, documentCote: r.documentCote }));
  }

  getOne(ctx: RequestContext, id: string) {
    return this.load(ctx, id, "read");
  }

  /** Loads an incident and checks the caller's access to the organisation of its box or folder (404 if none). */
  private async load(ctx: RequestContext, id: string, needed: "read" | "write") {
    const [incident] = await this.db.select().from(incidents).where(and(eq(incidents.tenantId, ctx.tenantId), eq(incidents.id, id)));
    if (!incident) throw new NotFoundException("Incident not found");
    const orgId = await this.targetOrganisation(ctx, incident.nodeId ?? undefined, incident.documentId ?? undefined);
    if (orgId) await this.tenancy.assertOrganisationAccess(ctx, orgId, needed);
    return incident;
  }

  async investigate(ctx: RequestContext, id: string) {
    await this.load(ctx, id, "write");
    // Conditional update: a second click finds nothing to change.
    const [updated] = await this.db.update(incidents).set({ status: "investigating" })
      .where(and(eq(incidents.id, id), eq(incidents.status, "open"))).returning();
    if (!updated) throw new BadRequestException("Incident is no longer open");
    return updated;
  }

  async notifyClient(ctx: RequestContext, id: string) {
    await this.load(ctx, id, "write");
    const [updated] = await this.db.update(incidents).set({ clientNotifiedAt: new Date() })
      .where(and(eq(incidents.id, id), isNull(incidents.clientNotifiedAt))).returning();
    if (!updated) throw new BadRequestException("Client already notified");
    return updated;
  }

  /** restored=true puts the box/folder back in service; false closes it as lost or destroyed for good. */
  async resolve(ctx: RequestContext, id: string, dto: ResolveIncidentDto) {
    await this.load(ctx, id, "write");
    return this.db.transaction(async (tx) => {
      const [incident] = await tx.select().from(incidents).where(eq(incidents.id, id)).for("update");
      if (!OPEN.includes(incident.status)) throw new BadRequestException(`Incident is ${incident.status}`);
      return this.close(tx, ctx, incident, dto);
    });
  }

  /** Used by the récolement when a missing folder or box shows up again. */
  async resolveOpenFor(tx: Tx, ctx: RequestContext, target: { nodeId?: string; documentId?: string }, resolution: string) {
    const where = target.nodeId ? eq(incidents.nodeId, target.nodeId) : eq(incidents.documentId, target.documentId!);
    const open = await tx.select().from(incidents).where(and(eq(incidents.tenantId, ctx.tenantId), where, inArray(incidents.status, OPEN)));
    for (const incident of open) await this.close(tx, ctx, incident, { resolution, restored: true });
    if (!open.length) {
      // No incident was open, but the status still said lost/missing: put it back anyway.
      if (target.nodeId) {
        await tx.update(nodes).set({ status: "active" }).where(and(eq(nodes.id, target.nodeId), eq(nodes.status, "lost")));
      }
      if (target.documentId) {
        await tx.update(documents).set({ status: "in_place" }).where(and(eq(documents.id, target.documentId), eq(documents.status, "missing")));
      }
    }
  }

  private async close(tx: Tx, ctx: RequestContext, incident: Incident, dto: ResolveIncidentDto) {
    if (dto.restored) {
      // Only a box or folder still flagged by an incident goes back in service (never a destroyed or restituted one).
      if (incident.nodeId) {
        await tx.update(nodes).set({ status: "active" })
          .where(and(eq(nodes.id, incident.nodeId), inArray(nodes.status, ["lost", "damaged"])));
      }
      if (incident.documentId) {
        await tx.update(documents).set({ status: "in_place" })
          .where(and(eq(documents.id, incident.documentId), inArray(documents.status, ["missing", "damaged"])));
      }
    }
    const [updated] = await tx.update(incidents).set({
      status: dto.restored ? "resolved" : "closed_unresolved",
      resolution: dto.resolution, resolvedBy: ctx.userId, resolvedAt: new Date(),
    }).where(eq(incidents.id, incident.id)).returning();
    await this.history.record(tx, ctx, {
      nodeId: incident.nodeId, documentId: incident.documentId, action: "incident_resolved",
      details: { incidentId: incident.id, restored: dto.restored, resolution: dto.resolution },
    });
    return updated;
  }

  private async targetOrganisation(ctx: RequestContext, nodeId?: string, documentId?: string) {
    if (nodeId) {
      const [n] = await this.db.select().from(nodes).where(and(eq(nodes.tenantId, ctx.tenantId), eq(nodes.id, nodeId)));
      if (!n) throw new NotFoundException("Box not found");
      return n.organisationId;
    }
    const [d] = await this.db.select().from(documents).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, documentId!)));
    if (!d) throw new NotFoundException("Document not found");
    return d.organisationId;
  }
}
