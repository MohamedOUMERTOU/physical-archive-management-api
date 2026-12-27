import { BadRequestException, HttpException, Inject, Injectable } from "@nestjs/common";
import { and, eq, inArray } from "drizzle-orm";
import { DB, Db } from "../../database/database.module";
import { documents, documentTypes, levelTypes, metadataFields, nodes, organisations } from "../../database/schema";
import { RequestContext } from "../../common/http/request-context.decorator";
import { TenancyService } from "../tenancy/tenancy.service";
import { DocumentTypesService } from "../document-types/document-types.service";
import { DocumentsService } from "./documents.service";
import { CreateDocumentDto, ImportDocumentsDto } from "./documents.dto";

type Field = typeof metadataFields.$inferSelect;
export type ImportLine = { row: number; cote: string; errors: string[] };
export type ImportReport = { total: number; valid: number; created: number; dryRun: boolean; mode: "all" | "valid"; lines: ImportLine[] };

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/** "31/12/2024", "2024-12-31" or an Excel serial day (45657) → a Date at midnight UTC. */
export function parseDay(raw: string): Date | null {
  const s = raw.trim();
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return checked(+m[3], +m[2], +m[1]);
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
  if (m) return checked(+m[1], +m[2], +m[3]);
  if (/^\d{5}$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Number(s) * 864e5);
  return null;
}
function checked(y: number, mo: number, d: number) {
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d ? date : null;
}

/**
 * Bulk creation of folders from a spreadsheet the front end has already read into rows.
 * Every row is checked first (company, type, box, cote, number, custom fields); nothing is created
 * while one row is wrong (mode "all"), or only the valid rows are created (mode "valid"). dryRun = check only.
 */
@Injectable()
export class DocumentsImportService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly tenancy: TenancyService,
    private readonly types: DocumentTypesService,
    private readonly documents: DocumentsService,
  ) {}

  async import(ctx: RequestContext, dto: ImportDocumentsDto): Promise<ImportReport> {
    const t = ctx.tenantId;
    const [orgs, typeRows, boxes, fieldRows] = await Promise.all([
      this.db.select().from(organisations).where(eq(organisations.tenantId, t)),
      this.db.select().from(documentTypes).where(eq(documentTypes.tenantId, t)),
      this.db.select({ id: nodes.id, cote: nodes.cote, organisationId: nodes.organisationId, status: nodes.status })
        .from(nodes).innerJoin(levelTypes, eq(levelTypes.id, nodes.levelTypeId))
        .where(and(eq(nodes.tenantId, t), eq(levelTypes.canHoldDocuments, true))),
      this.db.select().from(metadataFields).where(eq(metadataFields.tenantId, t)),
    ]);
    const writable = await this.tenancy.accessibleOrganisationIds(ctx, "write");
    const orgByName = new Map(orgs.map((o) => [norm(o.name), o]));
    const typeByName = new Map(typeRows.map((x) => [norm(x.name), x]));
    const boxByCote = new Map(boxes.map((b) => [norm(b.cote), b]));
    const fieldsByType = new Map<string, Field[]>();
    for (const f of fieldRows) fieldsByType.set(f.documentTypeId, [...(fieldsByType.get(f.documentTypeId) ?? []), f]);

    // Cotes and series numbers already used, to report duplicates before trying to insert.
    const cotes = dto.rows.map((r) => r.cote.trim()).filter(Boolean);
    const taken = new Set((cotes.length ? await this.db.select({ cote: documents.cote }).from(documents)
      .where(and(eq(documents.tenantId, t), inArray(documents.cote, cotes))) : []).map((r) => norm(r.cote)));
    const series = [...new Set(dto.rows.map((r) => r.serie?.trim()).filter((s): s is string => !!s))];
    const takenNumbers = new Set((series.length ? await this.db.select({ series: documents.series, number: documents.number })
      .from(documents).where(and(eq(documents.tenantId, t), inArray(documents.series, series))) : [])
      .map((r) => `${r.series}#${r.number}`));

    const seenCotes = new Set<string>(), seenNumbers = new Set<string>();
    const ready: { line: ImportLine; dto: CreateDocumentDto }[] = [];
    const lines: ImportLine[] = dto.rows.map((r, i) => {
      const line: ImportLine = { row: r.ligne ?? i + 2, cote: r.cote?.trim() ?? "", errors: [] };
      const err = (m: string) => line.errors.push(m);

      const org = orgByName.get(norm(r.societe ?? ""));
      if (!r.societe?.trim()) err("Société manquante");
      else if (!org) err(`Société inconnue : « ${r.societe} »`);
      else if (org.status === "left") err(`La société « ${org.name} » est partie : plus de nouveaux dossiers`);
      else if (writable && !writable.includes(org.id)) err(`Pas de droit d'écriture sur « ${org.name} »`);

      const type = typeByName.get(norm(r.type ?? ""));
      if (!r.type?.trim()) err("Type de dossier manquant");
      else if (!type) err(`Type de dossier inconnu : « ${r.type} »`);

      const box = boxByCote.get(norm(r.boite ?? ""));
      if (!r.boite?.trim()) err("Boîte manquante");
      else if (!box) err(`Boîte inconnue : « ${r.boite} »`);
      else if (box.status !== "active") err(`La boîte ${box.cote} n'est pas utilisable (${box.status})`);
      else if (org && box.organisationId && box.organisationId !== org.id) err(`La boîte ${box.cote} appartient à une autre société`);

      const cote = line.cote;
      if (!cote) err("Cote manquante");
      else if (taken.has(norm(cote))) err(`Cote déjà utilisée : ${cote}`);
      else if (seenCotes.has(norm(cote))) err(`Cote en double dans le fichier : ${cote}`);
      if (cote) seenCotes.add(norm(cote));

      let number: number | undefined;
      if (r.numero?.trim()) {
        number = Number(r.numero.replace(/\s/g, ""));
        if (!Number.isInteger(number) || number <= 0) { err(`Numéro invalide : « ${r.numero} »`); number = undefined; }
        else if (!r.serie?.trim()) err("Un numéro demande une série");
        else {
          const k = `${r.serie.trim()}#${number}`;
          if (takenNumbers.has(k)) err(`Numéro ${number} déjà utilisé dans la série ${r.serie.trim()}`);
          else if (seenNumbers.has(k)) err(`Numéro ${number} en double dans la série ${r.serie.trim()}`);
          seenNumbers.add(k);
        }
      }

      let documentDate: Date | undefined;
      if (r.date?.trim()) {
        const d = parseDay(r.date);
        if (!d) err(`Date invalide : « ${r.date} » (attendu JJ/MM/AAAA)`); else documentDate = d;
      }

      const metadata = type ? this.metadata(fieldsByType.get(type.id) ?? [], r.champs ?? {}, err) : {};
      if (!line.errors.length && org && type && box) {
        ready.push({ line, dto: {
          organisationId: org.id, nodeId: box.id, documentTypeId: type.id, cote,
          series: r.serie?.trim() || undefined, number, title: r.titre?.trim() || undefined, documentDate, metadata,
        } });
      }
      return line;
    });

    const valid = lines.filter((l) => !l.errors.length).length;
    const report: ImportReport = { total: lines.length, valid, created: 0, dryRun: dto.dryRun, mode: dto.mode, lines };
    // all: nothing is created while one row is wrong. valid: the valid rows are created, the wrong ones stay in the report.
    if (dto.dryRun || (dto.mode === "all" && valid !== lines.length)) return report;

    // Every row is valid: create them. A failure now (a cote taken meanwhile) stops the import and says where.
    for (const { line, dto: one } of ready) {
      try {
        await this.documents.create(ctx, one);
        report.created++;
      } catch (e) {
        const msg = e instanceof HttpException ? String((e.getResponse() as any)?.message ?? e.message) : (e as any)?.detail ?? String(e);
        line.errors.push(`Création refusée : ${msg}`);
        if (dto.mode === "valid") { report.valid--; continue; } // keep going: this row joins the rejected ones
        throw new BadRequestException({ message: `Import arrêté à la ligne ${line.row} après ${report.created} dossier(s) créé(s)`, report });
      }
    }
    return report;
  }

  /** Spreadsheet cells → the custom fields of the type, by label or key, converted to their type. */
  private metadata(fields: Field[], cells: Record<string, string | undefined>, err: (m: string) => void) {
    const byName = new Map<string, Field>();
    for (const f of fields) { byName.set(norm(f.label), f); byName.set(norm(f.key), f); }
    const out: Record<string, unknown> = {};
    for (const [name, rawValue] of Object.entries(cells)) {
      const raw = String(rawValue ?? "").trim();
      if (!raw) continue;
      const f = byName.get(norm(name));
      if (!f) { err(`Colonne « ${name} » : ce type de dossier n'a pas ce champ`); continue; }
      const options = f.options ?? [];
      const pick = (v: string) => options.find((o) => norm(o) === norm(v));
      switch (f.dataType) {
        case "text": out[f.key] = raw; break;
        case "number": {
          const n = Number(raw.replace(/\s/g, "").replace(",", "."));
          if (Number.isFinite(n)) out[f.key] = n; else err(`${f.label} : « ${raw} » n'est pas un nombre`);
          break;
        }
        case "date": {
          const d = parseDay(raw);
          if (d) out[f.key] = d.toISOString().slice(0, 10); else err(`${f.label} : date invalide « ${raw} »`);
          break;
        }
        case "boolean": {
          const v = norm(raw);
          if (["oui", "o", "x", "1", "true", "vrai", "yes"].includes(v)) out[f.key] = true;
          else if (["non", "n", "0", "false", "faux", "no"].includes(v)) out[f.key] = false;
          else err(`${f.label} : répondre oui ou non (« ${raw} »)`);
          break;
        }
        case "select": {
          const o = pick(raw);
          if (o) out[f.key] = o; else err(`${f.label} : « ${raw} » n'est pas dans la liste (${options.join(", ")})`);
          break;
        }
        case "multiselect": {
          const parts = raw.split(/[;,]/).map((p) => p.trim()).filter(Boolean);
          const picked = parts.map(pick);
          if (picked.every(Boolean)) out[f.key] = picked;
          else err(`${f.label} : valeurs hors liste dans « ${raw} » (${options.join(", ")})`);
          break;
        }
      }
    }
    for (const f of fields) if (f.required && out[f.key] === undefined) err(`${f.label} : champ obligatoire`);
    return out;
  }
}
