import { z } from "zod";

export const AddPieceDto = z.object({ label: z.string().min(1) });
export type AddPieceDto = z.infer<typeof AddPieceDto>;

export const ReceivePieceDto = z.object({
  heldAtNodeId: z.string().uuid().optional(), // the bureau d'ordre (transit node)
  note: z.string().optional(),
});
export type ReceivePieceDto = z.infer<typeof ReceivePieceDto>;

export const FilePieceDto = z.object({ scannedQr: z.string().min(1) });
export type FilePieceDto = z.infer<typeof FilePieceDto>;

export const WithdrawPieceDto = z.object({
  toName: z.string().min(1),
  toRelation: z.string().min(1), // "student", "proxy", ...
  dischargeLabel: z.string().default("Décharge de retrait"),
});
export type WithdrawPieceDto = z.infer<typeof WithdrawPieceDto>;
