import { z } from "zod";

export const CreateDocumentDto = z.object({
  organisationId: z.string().uuid(),
  nodeId: z.string().uuid(),
  documentTypeId: z.string().uuid(),
  classificationId: z.string().uuid().optional(),
  cote: z.string().min(1),
  series: z.string().optional(),
  number: z.number().int().positive().optional(),
  title: z.string().optional(),
  documentDate: z.coerce.date().optional(),
  metadata: z.record(z.string(), z.unknown()).default({}),
});
export type CreateDocumentDto = z.infer<typeof CreateDocumentDto>;

export const MoveDocumentDto = z.object({ toNodeId: z.string().uuid() });
export type MoveDocumentDto = z.infer<typeof MoveDocumentDto>;

export const LegalHoldDto = z.object({
  hold: z.boolean(),
  reason: z.string().min(1).optional(),
}).refine((d) => !d.hold || !!d.reason, { message: "a reason is required to freeze a folder", path: ["reason"] });
export type LegalHoldDto = z.infer<typeof LegalHoldDto>;

export const ListDocumentsQuery = z.object({
  organisationId: z.string().uuid().optional(),
  incomplete: z.enum(["true", "false"]).optional(),
  documentTypeId: z.string().uuid().optional(),
  nodeId: z.string().uuid().optional(), // folders of one box (box contents export)
  status: z.enum(["in_place", "on_loan", "missing", "damaged", "restituted", "destroyed"]).optional(),
  /** Words searched in the cote, title, series and metadata values. */
  q: z.string().trim().max(200).optional(),
  /** With a page, the answer is { items, total, page, pageSize }; without, the plain list (older callers). */
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type ListDocumentsQuery = z.infer<typeof ListDocumentsQuery>;

/** One spreadsheet row, columns already named by the front end. Custom fields go in champs, by label or key. */
const cell = z.preprocess((v) => (v === null || v === undefined ? undefined : String(v)), z.string().optional());
export const ImportDocumentRow = z.object({
  ligne: z.number().int().positive().optional(), // row number in the file, for the report
  societe: cell, type: cell, boite: cell,
  cote: z.preprocess((v) => (v == null ? "" : String(v)), z.string()),
  serie: cell, numero: cell, titre: cell, date: cell,
  champs: z.record(z.string(), cell).default({}),
});
export type ImportDocumentRow = z.infer<typeof ImportDocumentRow>;

export const ImportDocumentsDto = z.object({
  rows: z.array(ImportDocumentRow).min(1, "le fichier est vide").max(2000, "2 000 lignes au plus par import"),
  dryRun: z.boolean().default(true),
  /** all = one wrong row rejects the whole file; valid = valid rows are created, wrong ones are only reported */
  mode: z.enum(["all", "valid"]).default("all"),
});
export type ImportDocumentsDto = z.infer<typeof ImportDocumentsDto>;
