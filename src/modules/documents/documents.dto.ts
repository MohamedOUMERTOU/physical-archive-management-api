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
});
export type ListDocumentsQuery = z.infer<typeof ListDocumentsQuery>;
