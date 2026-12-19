import { z } from "zod";

export const CreateClassificationNodeDto = z.object({
  organisationId: z.string().uuid(),
  parentId: z.string().uuid().optional(),   // none = a root of this organisation's plan
  code: z.string().min(1),                  // e.g. "GX.2025.FACT"
  label: z.string().min(1),                 // e.g. "Factures"
});
export type CreateClassificationNodeDto = z.infer<typeof CreateClassificationNodeDto>;

export const TreeQuery = z.object({ organisationId: z.string().uuid() });
export type TreeQuery = z.infer<typeof TreeQuery>;
