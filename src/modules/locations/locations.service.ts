import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, count, eq, inArray, like, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { DB, Db } from "../../database/database.module";
import { documents, dossierPieces, levelTypes, nodes } from "../../database/schema";
import { RequestContext } from "../../common/http/request-context.decorator";
import { HistoryService } from "../history/history.service";
import { TenancyService } from "../tenancy/tenancy.service";
import { assertNodeOnHand } from "../../common/rules/folder-status";
import { CreateLevelTypeDto, CreateNodeDto, MoveNodeDto } from "./locations.dto";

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
    const [level] = await this.db.insert(levelTypes).values({ ...dto, tenantId: ctx.tenantId }).returning();
    return level;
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
    const id = randomUUID();
    let path = id;
    if (dto.parentId) {
      const parent = await this.getNode(ctx, dto.parentId);
      assertNodeOnHand(parent, "put anything in it");
      await this.assertHasRoom(ctx, parent);
      path = `${parent.path}/${id}`;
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
