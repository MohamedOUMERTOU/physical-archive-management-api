import { z } from "zod";

/**
 * depth: 0 = biggest (room). Leave it out to add the level at the bottom, or give beforeLevelId to
 * insert it just above an existing level (that level and the smaller ones move down one step).
 */
export const CreateLevelTypeDto = z.object({
  name: z.string().min(1),
  depth: z.number().int().min(0).optional(),
  beforeLevelId: z.string().uuid().optional(),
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

export const UpdateLevelTypeDto = z.object({ name: z.string().min(1) });
export type UpdateLevelTypeDto = z.infer<typeof UpdateLevelTypeDto>;

/** Fix a place: its cote, its label, its capacity (null = no limit). */
export const UpdateNodeDto = z.object({
  cote: z.string().min(1).optional(),
  label: z.string().nullable().optional(),
  capacity: z.number().int().positive().nullable().optional(),
  // Place on the room plan; null puts it back to automatic placement.
  layout: z.object({
    face: z.enum(["f1", "f2", "f3", "f4", "centre"]),
    order: z.number().int().min(1).max(99),
    offset: z.number().int().min(-100).max(100).default(0),
  }).strict().nullable().optional(),
});
export type UpdateNodeDto = z.infer<typeof UpdateNodeDto>;

export const MoveNodeDto = z.object({ toParentId: z.string().uuid() });
export type MoveNodeDto = z.infer<typeof MoveNodeDto>;
