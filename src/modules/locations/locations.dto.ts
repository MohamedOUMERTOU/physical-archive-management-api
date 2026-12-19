import { z } from "zod";

export const CreateLevelTypeDto = z.object({
  name: z.string().min(1),
  depth: z.number().int().min(0),
  canHoldDocuments: z.boolean().default(false),
});
export type CreateLevelTypeDto = z.infer<typeof CreateLevelTypeDto>;

export const CreateNodeDto = z.object({
  parentId: z.string().uuid().optional(),
  levelTypeId: z.string().uuid(),
  organisationId: z.string().uuid().optional(),
  kind: z.enum(["standard", "virtual", "transit"]).default("standard"),
  cote: z.string().min(1),
  label: z.string().optional(),
  capacity: z.number().int().positive().optional(),
  withQr: z.boolean().default(false),
});
export type CreateNodeDto = z.infer<typeof CreateNodeDto>;

export const MoveNodeDto = z.object({ toParentId: z.string().uuid() });
export type MoveNodeDto = z.infer<typeof MoveNodeDto>;
