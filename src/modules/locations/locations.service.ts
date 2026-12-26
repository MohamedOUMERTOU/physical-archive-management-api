import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, count, eq, inArray, like, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { DB, Db } from "../../database/database.module";
import { documents, dossierPieces, levelTypes, nodes } from "../../database/schema";
import { RequestContext } from "../../common/http/request-context.decorator";
import { HistoryService } from "../history/history.service";
import { TenancyService } from "../tenancy/tenancy.service";
import { assertNodeOnHand } from "../../common/rules/folder-status";
import { CreateLevelTypeDto, CreateNodeDto, MoveNodeDto, UpdateLevelTypeDto, UpdateNodeDto } from "./locations.dto";

type Node = typeof nodes.$inferSelect;
export type TreeNode = Node & { children: TreeNode[] };

/** The physical tree: levels (room, shelf, box), places, QR scan, moves. */
@Injectable()
export class LocationsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly history: HistoryService,
    private readonly tenancy: TenancyService,
  ) {}

  // ---------- levels ----------

  async createLevelType(ctx: RequestContext, dto: CreateLevelTypeDto) {
    const { beforeLevelId, depth: asked, ...values } = dto;
    return this.db.transaction(async (tx) => {
      const existing = await tx.select().from(levelTypes).where(eq(levelTypes.tenantId, ctx.tenantId)).for("update");
      let depth = asked ?? (existing.length ? Math.max(...existing.map((l) => l.depth)) + 1 : 0);
      if (beforeLevelId) {
        const before = existing.find((l) => l.id === beforeLevelId);
        if (!before) throw new NotFoundException("Level not found");
        depth = before.depth;
        // Shift the smaller levels down one step. Their order does not change, so every place stays valid.
        // Two steps (+1000 then -999) because depth is unique per tenant.
        const below = and(eq(levelTypes.tenantId, ctx.tenantId), sql`${levelTypes.depth} >= ${depth}`);
        await tx.update(levelTypes).set({ depth: sql`${levelTypes.depth} + 1000` }).where(below);
        await tx.update(levelTypes).set({ depth: sql`${levelTypes.depth} - 999` })
          .where(and(eq(levelTypes.tenantId, ctx.tenantId), sql`${levelTypes.depth} >= 1000`));
      }
      const [level] = await tx.insert(levelTypes).values({ ...values, depth, tenantId: ctx.tenantId }).returning();
      return level;
    });
  }

  async updateLevelType(ctx: RequestContext, id: string, dto: UpdateLevelTypeDto) {
    const [level] = await this.db.update(levelTypes).set({ name: dto.name })
      .where(and(eq(levelTypes.tenantId, ctx.tenantId), eq(levelTypes.id, id))).returning();
    if (!level) throw new NotFoundException("Level not found");
    return level;
  }

  /** Only a level no place uses yet: a level added by mistake. The others keep their order. */
  async deleteLevelType(ctx: RequestContext, id: string) {
    const [level] = await this.db.select().from(levelTypes).where(and(eq(levelTypes.tenantId, ctx.tenantId), eq(levelTypes.id, id)));
    if (!level) throw new NotFoundException("Level not found");
    const [{ used }] = await this.db.select({ used: count() }).from(nodes).where(eq(nodes.levelTypeId, id));
    if (used > 0) throw new BadRequestException(`Level ${level.name} is used by ${used} place(s): it cannot be deleted`);
    await this.db.delete(levelTypes).where(eq(levelTypes.id, id));
    return { deleted: true };
  }

  listLevelTypes(ctx: RequestContext) {
    return this.db.select().from(levelTypes).where(eq(levelTypes.tenantId, ctx.tenantId)).orderBy(asc(levelTypes.depth));
  }

  // ---------- nodes ----------

  async createNode(ctx: RequestContext, dto: CreateNodeDto) {
    if (dto.organisationId) {
      await this.tenancy.getOrganisation(ctx, dto.organisationId);
      await this.tenancy.assertOrganisationAccess(ctx, dto.organisationId, "write");
      await this.tenancy.assertOrganisationOpen(ctx, dto.organisationId);
    }
    const level = await this.getLevel(ctx, dto.levelTypeId);
    const id = randomUUID();
    let path = id;
    if (dto.parentId) {
      const parent = await this.getNode(ctx, dto.parentId);
      assertNodeOnHand(parent, "put anything in it");
      await this.assertCanContain(ctx, parent, level);
      await this.assertHasRoom(ctx, parent);
      path = `${parent.path}/${id}`;
    } else if (level.canHoldDocuments) {
      throw new BadRequestException(`A ${level.name} goes inside a place (room, shelf…), not at the top`);
    }
    const { withQr, ...values } = dto;
    const [node] = await this.db.insert(nodes).values({
      ...values, id, path, tenantId: ctx.tenantId,
      qrCode: withQr ? newQrCode() : null,
    }).returning();
    return node;
  }

  async getNode(ctx: RequestContext, id: string) {
    const [node] = await this.db.select().from(nodes).where(and(eq(nodes.tenantId, ctx.tenantId), eq(nodes.id, id)));
    if (!node) throw new NotFoundException(`Node ${id} not found`);
    return node;
  }

  /** Whole physical tree, nested, in one query. */
  async tree(ctx: RequestContext): Promise<TreeNode[]> {
    const rows = await this.db.select().from(nodes).where(eq(nodes.tenantId, ctx.tenantId)).orderBy(asc(nodes.path));
    const byId = new Map<string, TreeNode>(rows.map((r) => [r.id, { ...r, children: [] }]));
    const roots: TreeNode[] = [];
    for (const node of byId.values()) {
      const parent = node.parentId ? byId.get(node.parentId) : undefined;
      (parent ? parent.children : roots).push(node);
    }
    return roots;
  }

  /** Ordered ancestors of a node, root first: S1 › S1-E05 › S1-E05-B03 */
  async breadcrumb(node: Node) {
    const ids = node.path.split("/");
    const rows = await this.db.select({ id: nodes.id, cote: nodes.cote, label: nodes.label }).from(nodes).where(inArray(nodes.id, ids));
    return rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  }

  /**
   * Moves a node (usually a box) under a new parent. Folders inside follow on their own.
   * A box needs "write" access to its organisation. A shared node (room, shelf) may hold boxes of
   * several organisations, so only an admin may move it.
   */
  move(ctx: RequestContext, id: string, dto: MoveNodeDto) {
    return this.db.transaction(async (tx) => {
      const node = await this.getNode(ctx, id);
      if (node.organisationId) await this.tenancy.assertOrganisationAccess(ctx, node.organisationId, "write");
      else if (ctx.role !== "admin") throw new ForbiddenException("Only an admin can move a shared place (room, shelf)");
      assertNodeOnHand(node, "move it");
      const target = await this.getNode(ctx, dto.toParentId);
      assertNodeOnHand(target, "put anything in it");
      await this.assertCanContain(ctx, target, await this.getLevel(ctx, node.levelTypeId));
      if (target.path === node.path || target.path.startsWith(node.path + "/")) {
        throw new BadRequestException("Cannot move a node inside itself");
      }
      if (node.parentId === target.id) throw new BadRequestException("Already there");
      await this.assertHasRoom(ctx, target);

      const oldPrefix = node.path;
      const newPrefix = `${target.path}/${node.id}`;
      await tx.update(nodes).set({ parentId: target.id }).where(eq(nodes.id, node.id));
      await tx.update(nodes)
        .set({ path: sql`${newPrefix} || substr(${nodes.path}, ${oldPrefix.length + 1})` })
        .where(and(eq(nodes.tenantId, ctx.tenantId), like(nodes.path, `${oldPrefix}%`)));
      await this.history.record(tx, ctx, { nodeId: node.id, action: "moved", fromNodeId: node.parentId, toNodeId: target.id });

      const [moved] = await tx.select().from(nodes).where(eq(nodes.id, node.id));
      return moved;
    });
  }

  /**
   * Fix a place's cote, label or capacity. Same rights as moving it: write access for a box,
   * admin for a shared place. The capacity cannot go below what it already holds.
   */
  async updateNode(ctx: RequestContext, id: string, dto: UpdateNodeDto) {
    const node = await this.getNode(ctx, id);
    await this.assertMayChange(ctx, node);
    if (dto.capacity) {
      const [{ n }] = await this.db.select({ n: count() }).from(nodes)
        .where(and(eq(nodes.parentId, id), eq(nodes.status, "active")));
      if (n > dto.capacity) throw new BadRequestException(`${node.cote} already holds ${n}: capacity cannot be ${dto.capacity}`);
    }
    if (dto.layout) {
      // The plan places the furniture of a room (cabinets, racks): not the room itself, not a box.
      const parent = node.parentId ? await this.getNode(ctx, node.parentId) : null;
      const level = await this.getLevel(ctx, node.levelTypeId);
      if (!parent || parent.parentId || level.canHoldDocuments) {
        throw new BadRequestException(`${node.cote} is not a piece of furniture standing in a room: it has no place on the plan`);
      }
    }
    const [updated] = await this.db.update(nodes).set(dto).where(eq(nodes.id, id)).returning();
    return updated;
  }

  /**
   * Remove a place created by mistake. Only an empty place that never held anything: as soon as
   * something happened there (a folder, a move, a récolement, an incident), its history keeps it.
   */
  async deleteNode(ctx: RequestContext, id: string) {
    const node = await this.getNode(ctx, id);
    await this.assertMayChange(ctx, node);
    const [{ children }] = await this.db.select({ children: count() }).from(nodes).where(eq(nodes.parentId, id));
    if (children > 0) throw new BadRequestException(`${node.cote} still contains ${children} place(s): empty it first`);
    const [{ folders }] = await this.db.select({ folders: count() }).from(documents).where(eq(documents.nodeId, id));
    if (folders > 0) throw new BadRequestException(`${node.cote} holds ${folders} folder(s): it cannot be deleted`);
    try {
      await this.db.delete(nodes).where(eq(nodes.id, id));
    } catch (err: any) {
      if ((err?.cause ?? err)?.code === "23503") {
        throw new BadRequestException(`${node.cote} has a history (moves, checks, incidents…): it cannot be deleted`);
      }
      throw err;
    }
    return { deleted: true };
  }

  /** History of a box (moves, restitution, incidents). A box of another organisation answers 404. */
  async nodeHistory(ctx: RequestContext, id: string) {
    const node = await this.getNode(ctx, id);
    if (node.organisationId) await this.tenancy.assertOrganisationAccess(ctx, node.organisationId, "read");
    return this.history.forNode(ctx, id);
  }

  // ---------- scan ----------

  /** What the phone shows after scanning a box: the folders inside and the pieces waiting to be filed. */
  async scan(ctx: RequestContext, qrCode: string) {
    const [box] = await this.db.select().from(nodes).where(and(eq(nodes.tenantId, ctx.tenantId), eq(nodes.qrCode, qrCode)));
    if (!box) throw new NotFoundException("No box with this QR code");
    if (box.organisationId) await this.tenancy.assertOrganisationAccess(ctx, box.organisationId, "read");
    const allowed = await this.tenancy.accessibleOrganisationIds(ctx);
    const where = [eq(documents.tenantId, ctx.tenantId), eq(documents.nodeId, box.id)];
    if (allowed) where.push(inArray(documents.organisationId, allowed.length ? allowed : ["00000000-0000-0000-0000-000000000000"]));
    const folders = await this.db.select().from(documents)
      .where(and(...where))
      .orderBy(asc(documents.series), asc(documents.number));
    const pendingPieces = folders.length
      ? await this.db.select().from(dossierPieces)
          .where(and(inArray(dossierPieces.documentId, folders.map((f) => f.id)), eq(dossierPieces.status, "received")))
      : [];
    return { box, folders, pendingPieces };
  }

  // ---------- rules used by other modules ----------

  /** A folder may only go into an active box (or virtual box) of the same organisation. */
  async assertCanHoldFolder(ctx: RequestContext, nodeId: string, organisationId: string) {
    const [row] = await this.db.select({ node: nodes, level: levelTypes }).from(nodes)
      .innerJoin(levelTypes, eq(levelTypes.id, nodes.levelTypeId))
      .where(and(eq(nodes.tenantId, ctx.tenantId), eq(nodes.id, nodeId)));
    if (!row) throw new NotFoundException("Box not found");
    const { node, level } = row;
    if (node.kind === "transit") throw new BadRequestException("A folder cannot be stored in the bureau d'ordre");
    if (!level.canHoldDocuments && node.kind !== "virtual") {
      throw new BadRequestException(`${node.cote} is a ${level.name}: folders go in a box or a virtual box`);
    }
    if (node.status !== "active") throw new BadRequestException(`${node.cote} is ${node.status}`);
    if (node.organisationId && node.organisationId !== organisationId) {
      throw new BadRequestException(`${node.cote} belongs to another organisation`);
    }
    return node;
  }

  async assertIsTransit(ctx: RequestContext, nodeId: string) {
    const node = await this.getNode(ctx, nodeId);
    if (node.kind !== "transit") throw new BadRequestException(`${node.cote} is not a bureau d'ordre (transit node)`);
    return node;
  }

  private async getLevel(ctx: RequestContext, id: string) {
    const [level] = await this.db.select().from(levelTypes).where(and(eq(levelTypes.tenantId, ctx.tenantId), eq(levelTypes.id, id)));
    if (!level) throw new NotFoundException("Level not found");
    return level;
  }

  /** Levels go from big to small: a room holds shelves, a shelf holds boxes, a box holds folders only. */
  private async assertCanContain(ctx: RequestContext, parent: Node, childLevel: typeof levelTypes.$inferSelect) {
    if (parent.kind === "transit") throw new BadRequestException(`${parent.cote} is a bureau d'ordre: it holds pieces, not places`);
    if (parent.kind === "virtual") throw new BadRequestException(`${parent.cote} is a virtual box: it holds folders, not places`);
    const parentLevel = await this.getLevel(ctx, parent.levelTypeId);
    if (parentLevel.canHoldDocuments) throw new BadRequestException(`${parent.cote} is a ${parentLevel.name}: it holds folders, not places`);
    if (childLevel.depth <= parentLevel.depth) {
      throw new BadRequestException(`A ${childLevel.name} cannot go inside a ${parentLevel.name}: levels go from the biggest to the smallest`);
    }
  }

  /** Box: write access to its organisation. Shared place (room, shelf): admin only. */
  private async assertMayChange(ctx: RequestContext, node: Node) {
    if (node.organisationId) await this.tenancy.assertOrganisationAccess(ctx, node.organisationId, "write");
    else if (ctx.role !== "admin") throw new ForbiddenException("Only an admin can change a shared place (room, shelf)");
  }

  private async assertHasRoom(ctx: RequestContext, parent: Node) {
    if (!parent.capacity) return;
    const [{ n }] = await this.db.select({ n: count() }).from(nodes)
      .where(and(eq(nodes.tenantId, ctx.tenantId), eq(nodes.parentId, parent.id), eq(nodes.status, "active")));
    if (n >= parent.capacity) throw new BadRequestException(`${parent.cote} is full (${n}/${parent.capacity})`);
  }
}

/** Opaque label code. It never encodes the location, so moving a box keeps its label valid. */
function newQrCode() {
  return `QR-${randomUUID().slice(0, 8).toUpperCase()}`;
}
