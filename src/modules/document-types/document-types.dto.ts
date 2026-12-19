import { z } from "zod";

const FieldBase = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]*$/, "lowercase letters, digits and _ only"),
  label: z.string().min(1),
  dataType: z.enum(["text", "number", "date", "boolean", "select", "multiselect"]),
  required: z.boolean().default(false),
  options: z.array(z.string().min(1)).optional(),
  searchable: z.boolean().default(true),
});
const selectHasOptions = (f: z.infer<typeof FieldBase>) => !["select", "multiselect"].includes(f.dataType) || (f.options?.length ?? 0) > 0;
const selectHasOptionsError = { message: "select fields need options", path: ["options"] };

export const FieldDto = FieldBase.refine(selectHasOptions, selectHasOptionsError);

export const RequiredPieceDto = z.object({
  label: z.string().min(1),
  mandatory: z.boolean().default(true),
});

export const RetentionDto = z.object({
  keepYears: z.number().int().positive(),
  finalAction: z.enum(["destroy", "keep_forever", "review"]).default("review"),
  legalBasis: z.string().optional(),
});

export const CreateDocumentTypeDto = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  fields: z.array(FieldDto).default([]),
  requiredPieces: z.array(RequiredPieceDto).default([]),
  retention: RetentionDto.optional(),
});
export type CreateDocumentTypeDto = z.infer<typeof CreateDocumentTypeDto>;

/**
 * The whole type as it should be after the change. Items with an id are kept and updated,
 * items without one are added, existing items left out are removed (when that is allowed).
 */
export const UpdateDocumentTypeDto = z.object({
  name: z.string().min(1),
  description: z.string().nullish(),
  fields: z.array(FieldBase.extend({ id: z.uuid().optional() }).refine(selectHasOptions, selectHasOptionsError)).default([]),
  requiredPieces: z.array(RequiredPieceDto.extend({ id: z.uuid().optional() })).default([]),
  retention: RetentionDto.nullable(),
});
export type UpdateDocumentTypeDto = z.infer<typeof UpdateDocumentTypeDto>;
