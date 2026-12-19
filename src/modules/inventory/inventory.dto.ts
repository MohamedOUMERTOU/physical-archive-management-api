import { z } from "zod";

/** Récolement of a shelf: scan the QR of every box you see on it. */
export const ShelfCheckDto = z.object({
  campaign: z.string().min(1),                       // "Récolement 2026 - Salle 1"
  shelfId: z.string().uuid(),
  scannedBoxQrs: z.array(z.string().min(1)),
});
export type ShelfCheckDto = z.infer<typeof ShelfCheckDto>;

/** Récolement of a box: scan the box, then list the folder cotes you find inside. */
export const BoxCheckDto = z.object({
  campaign: z.string().min(1),
  boxQr: z.string().min(1),
  foundCotes: z.array(z.string().min(1)),
});
export type BoxCheckDto = z.infer<typeof BoxCheckDto>;

export const CampaignQuery = z.object({ campaign: z.string().min(1) });
export type CampaignQuery = z.infer<typeof CampaignQuery>;
