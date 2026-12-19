import { z } from "zod";

/** One-folder requests. Each type has its own required fields. */
export const CreateRequestDto = z.discriminatedUnion("type", [
  z.object({ type: z.literal("copy"), documentId: z.string().uuid(), reason: z.string().optional() }),
  z.object({
    type: z.literal("original"),           // consultation sur place: the folder does not leave
    documentId: z.string().uuid(),
    reason: z.string().optional(),
    visitorName: z.string().min(1),
    visitorOrganisation: z.string().optional(),
  }),
  z.object({
    type: z.literal("loan"),               // the folder leaves and must come back
    documentId: z.string().uuid(),
    reason: z.string().optional(),
    dueAt: z.coerce.date().refine((d) => d > new Date(), "due date must be in the future"),
  }),
  z.object({
    type: z.literal("transfer"),           // move the folder to another box
    documentId: z.string().uuid(),
    reason: z.string().optional(),
    targetNodeId: z.string().uuid(),
  }),
]);
export type CreateRequestDto = z.infer<typeof CreateRequestDto>;

/** An organisation leaves and takes back all its archives. */
export const CreateRestitutionDto = z.object({
  organisationId: z.string().uuid(),
  reason: z.string().optional(),
});
export type CreateRestitutionDto = z.infer<typeof CreateRestitutionDto>;

export const RejectRequestDto = z.object({ reason: z.string().min(1) });
export type RejectRequestDto = z.infer<typeof RejectRequestDto>;

export const ListRequestsQuery = z.object({
  status: z.enum(["pending", "approved", "rejected", "delivered", "returned", "closed", "cancelled"]).optional(),
  type: z.enum(["copy", "original", "loan", "destruction", "transfer", "restitution"]).optional(),
  documentId: z.string().uuid().optional(),
  overdue: z.enum(["true"]).optional(),   // loans not returned after their due date
});
export type ListRequestsQuery = z.infer<typeof ListRequestsQuery>;
