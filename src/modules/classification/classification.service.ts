import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, eq } from "drizzle-orm";
import { randomUUID } from "crypto";
import { DB, Db } from "../../database/database.module";
import { classificationNodes } from "../../database/schema";
import { RequestContext } from "../../common/http/request-context.decorator";
import { TenancyService } from "../tenancy/tenancy.service";
import { CreateClassificationNodeDto, TreeQuery } from "./classification.dto";

type Row = typeof classificationNodes.$inferSelect;
type TreeNode = Row & { children: TreeNode[] };

/** The plan de classement: a second tree, per organisation (GX › 2025 › Factures). */
@Injectable()
export class ClassificationService {
  constructor(@Inject(DB) private readonly db: Db, private readonly tenancy: TenancyService) {}

  async create(ctx: RequestContext, dto: CreateClassificationNodeDto) {
    await this.tenancy.getOrganisation(ctx, dto.organisationId);
    await this.tenancy.assertOrganisationAccess(ctx, dto.organisationId, "manage");
    const id = randomUUID();
    let path = id;
    if (dto.parentId) {
      const parent = await this.get(ctx, dto.parentId);
      if (parent.organisationId !== dto.organisationId) throw new BadRequestException("Parent belongs to another organisation");
      path = `${parent.path}/${id}`;
    }
    const [node] = await this.db.insert(classificationNodes).values({ ...dto, id, path, tenantId: ctx.tenantId }).returning();
    return node;
  }

  async tree(ctx: RequestContext, q: TreeQuery): Promise<TreeNode[]> {
    await this.tenancy.assertOrganisationAccess(ctx, q.organisationId, "read");
    const rows = await this.db.select().from(classificationNodes)
      .where(and(eq(classificationNodes.tenantId, ctx.tenantId), eq(classificationNodes.organisationId, q.organisationId)))
      .orderBy(asc(classificationNodes.path));
    const byId = new Map<string, TreeNode>(rows.map((r) => [r.id, { ...r, children: [] }]));
    const roots: TreeNode[] = [];
    for (const n of byId.values()) {
      const p = n.parentId ? byId.get(n.parentId) : undefined;
      (p ? p.children : roots).push(n);
    }
    return roots;
  }

  async get(ctx: RequestContext, id: string) {
    const [n] = await this.db.select().from(classificationNodes)
      .where(and(eq(classificationNodes.tenantId, ctx.tenantId), eq(classificationNodes.id, id)));
    if (!n) throw new NotFoundException("Classification node not found");
    return n;
  }

  /** Used when filing a folder: its place in the plan must belong to the same organisation. */
  async assertBelongsTo(ctx: RequestContext, id: string, organisationId: string) {
    const n = await this.get(ctx, id);
    if (n.organisationId !== organisationId) throw new BadRequestException(`${n.code} belongs to another organisation's plan`);
    return n;
  }
}
