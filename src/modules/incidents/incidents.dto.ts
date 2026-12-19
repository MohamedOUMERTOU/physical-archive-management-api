import { z } from "zod";

export const IncidentType = z.enum(["lost", "damaged_water", "damaged_fire", "damaged_pests", "damaged_other"]);

export const CreateIncidentDto = z.object({
  type: IncidentType,
  nodeId: z.string().uuid().optional(),      // a whole box
  documentId: z.string().uuid().optional(),  // or a single folder
  description: z.string().min(1),
}).refine((d) => !!d.nodeId !== !!d.documentId, { message: "give either nodeId (a box) or documentId (a folder)", path: ["nodeId"] });
export type CreateIncidentDto = z.infer<typeof CreateIncidentDto>;

export const ResolveIncidentDto = z.object({
  resolution: z.string().min(1),             // "found on shelf E07", "restored by provider"...
  restored: z.boolean(),                     // true: box/folder back in service. false: closed as lost for good.
});
export type ResolveIncidentDto = z.infer<typeof ResolveIncidentDto>;

export const ListIncidentsQuery = z.object({
  status: z.enum(["open", "investigating", "resolved", "closed_unresolved"]).optional(),
});
export type ListIncidentsQuery = z.infer<typeof ListIncidentsQuery>;
