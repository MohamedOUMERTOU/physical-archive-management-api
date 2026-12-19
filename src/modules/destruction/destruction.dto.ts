import { z } from "zod";

export const ProposeBatchDto = z.object({
  organisationId: z.string().uuid(),
  dueBefore: z.coerce.date().optional(),   // default: today. Folders whose retention ends before this date.
  note: z.string().optional(),
});
export type ProposeBatchDto = z.infer<typeof ProposeBatchDto>;

export const ExcludeItemDto = z.object({ reason: z.string().min(1) });
export type ExcludeItemDto = z.infer<typeof ExcludeItemDto>;

export const ClientApprovalDto = z.object({ approverName: z.string().min(1) });
export type ClientApprovalDto = z.infer<typeof ClientApprovalDto>;

export const ExecuteBatchDto = z.object({
  pvNumber: z.string().min(1),             // procès-verbal de destruction
  method: z.string().min(1),               // "broyage", "incinération"...
  provider: z.string().optional(),
});
export type ExecuteBatchDto = z.infer<typeof ExecuteBatchDto>;

export const ListBatchesQuery = z.object({
  organisationId: z.string().uuid().optional(),
  status: z.enum(["proposed", "approved_internal", "approved_client", "executed", "cancelled"]).optional(),
});
export type ListBatchesQuery = z.infer<typeof ListBatchesQuery>;
