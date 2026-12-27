import { BadRequestException, HttpException, Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { DB, Db } from "../../database/database.module";
import { levelTypes, nodes, organisations } from "../../database/schema";
import { RequestContext } from "../../common/http/request-context.decorator";
import { TenancyService } from "../tenancy/tenancy.service";
import { LocationsService } from "./locations.service";
import { CreateNodeDto, ImportNodesDto } from "./locations.dto";

export type NodeImportLine = { row: number; cote: string; errors: string[] };
export type NodeImportReport = { total: number; valid: number; created: number; dryRun: boolean; mode: "all" | "valid"; lines: NodeImportLine[] };

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/**
 * Bulk creation of boxes (or any place) from a spreadsheet: parent cote, cote, label, company, capacity.
 * Same contract as the folder import: every row checked first, nothing created while one is wrong.
 * A box (the level that holds folders) gets a QR code; a row may also name another level.
 */
@Injectable()
export class LocationsImportService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly tenancy: TenancyService,
    private readonly locations: LocationsService,
  ) {}

  async import(ctx: RequestContext, dto: ImportNodesDto): Promise<NodeImportReport> {
    const t = ctx.tenantId;
    const [levels, orgs, places] = await Promise.all([
      this.db.select().from(levelTypes).where(eq(levelTypes.tenantId, t)),
      this.db.select().from(organisations).where(eq(organisations.tenantId, t)),
      this.db.select().from(nodes).where(eq(nodes.tenantId, t)),
    ]);
    const writable = await this.tenancy.accessibleOrganisationIds(ctx, "write");
    const boxLevel = levels.find((l) => l.canHoldDocuments);
    const levelByName = new Map(levels.map((l) => [norm(l.name), l]));
    const levelById = new Map(levels.map((l) => [l.id, l]));
    const orgByName = new Map(orgs.map((o) => [norm(o.name), o]));
    const placeByCote = new Map(places.map((p) => [norm(p.cote), p]));
    const activeChildren = new Map<string, number>();
    for (const p of places) if (p.parentId && p.status === "active") activeChildren.set(p.parentId, (activeChildren.get(p.parentId) ?? 0) + 1);

    const seen = new Set<string>();
    const ready: { line: NodeImportLine; dto: CreateNodeDto }[] = [];
    const lines = dto.rows.map((r, i): NodeImportLine => {
      const line: NodeImportLine = { row: r.ligne ?? i + 2, cote: r.cote?.trim() ?? "", errors: [] };
      const err = (m: string) => line.errors.push(m);

      const level = r.niveau?.trim() ? levelByName.get(norm(r.niveau)) : boxLevel;
      if (r.niveau?.trim() && !level) err(`Niveau inconnu : « ${r.niveau} »`);
      else if (!level) err("Aucun niveau ne reçoit les dossiers : créez d'abord le niveau Boîte");

      const parent = placeByCote.get(norm(r.parent ?? ""));
      if (!r.parent?.trim()) err("Emplacement parent manquant");
      else if (!parent) err(`Emplacement parent inconnu : « ${r.parent} »`);
      else if (parent.status !== "active") err(`${parent.cote} n'est pas utilisable (${parent.status})`);
      else if (parent.kind !== "standard") err(`${parent.cote} ne peut pas contenir d'emplacement`);
      else if (level) {
        const pl = levelById.get(parent.levelTypeId)!;
        if (pl.canHoldDocuments) err(`${parent.cote} est un(e) ${pl.name} : il reçoit des dossiers, pas des emplacements`);
        else if (level.depth <= pl.depth) err(`Un(e) ${level.name} ne va pas dans un(e) ${pl.name}`);
        else if (parent.capacity) {
          const n = (activeChildren.get(parent.id) ?? 0) + 1;
          if (n > parent.capacity) err(`${parent.cote} est plein (${parent.capacity} place${parent.capacity > 1 ? "s" : ""})`);
          activeChildren.set(parent.id, n);
        }
      }

      let organisationId: string | undefined;
      if (r.societe?.trim()) {
        const org = orgByName.get(norm(r.societe));
        if (!org) err(`Société inconnue : « ${r.societe} »`);
        else if (org.status === "left") err(`La société « ${org.name} » est partie`);
        else if (writable && !writable.includes(org.id)) err(`Pas de droit d'écriture sur « ${org.name} »`);
        else organisationId = org.id;
      } else if (level?.canHoldDocuments) err("Une boîte appartient à une société : colonne Société manquante");
      else if (ctx.role !== "admin") err("Seul un administrateur crée un emplacement partagé (sans société)");

      const cote = line.cote;
      if (!cote) err("Cote manquante");
      else if (placeByCote.has(norm(cote))) err(`Cote déjà utilisée : ${cote}`);
      else if (seen.has(norm(cote))) err(`Cote en double dans le fichier : ${cote}`);
      if (cote) seen.add(norm(cote));

      let capacity: number | undefined;
      if (r.capacite?.trim()) {
        capacity = Number(r.capacite.replace(/\s/g, ""));
        if (!Number.isInteger(capacity) || capacity <= 0) { err(`Capacité invalide : « ${r.capacite} »`); capacity = undefined; }
      }

      if (!line.errors.length && level && parent) {
        ready.push({ line, dto: {
          parentId: parent.id, levelTypeId: level.id, organisationId, kind: "standard", cote,
          label: r.libelle?.trim() || undefined, capacity, withQr: level.canHoldDocuments,
        } });
      }
      return line;
    });

    const valid = lines.filter((l) => !l.errors.length).length;
    const report: NodeImportReport = { total: lines.length, valid, created: 0, dryRun: dto.dryRun, mode: dto.mode, lines };
    // all: nothing is created while one row is wrong. valid: the valid rows are created, the wrong ones stay in the report.
    if (dto.dryRun || (dto.mode === "all" && valid !== lines.length)) return report;

    for (const { line, dto: one } of ready) {
      try {
        await this.locations.createNode(ctx, one);
        report.created++;
      } catch (e) {
        const msg = e instanceof HttpException ? String((e.getResponse() as any)?.message ?? e.message) : (e as any)?.detail ?? String(e);
        line.errors.push(`Création refusée : ${msg}`);
        if (dto.mode === "valid") { report.valid--; continue; } // keep going: this row joins the rejected ones
        throw new BadRequestException({ message: `Import arrêté à la ligne ${line.row} après ${report.created} emplacement(s) créé(s)`, report });
      }
    }
    return report;
  }
}

