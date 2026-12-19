import { BadRequestException } from "@nestjs/common";

type DocumentStatus = "in_place" | "on_loan" | "missing" | "damaged" | "restituted" | "destroyed";
type NodeStatus = "active" | "lost" | "damaged" | "restituted" | "destroyed";

/** Physically in its box: the folder can be moved, pieces filed into it or withdrawn from it. */
export const ON_HAND: DocumentStatus[] = ["in_place", "damaged"];
/** Gone for good: only the history remains, nothing more can happen to it. */
export const GONE: DocumentStatus[] = ["destroyed", "restituted"];

/** Throws 400 unless the folder's status is in `allowed`. `action` says what was refused, in plain words. */
export function assertFolderStatus(doc: { cote: string; status: DocumentStatus }, allowed: DocumentStatus[], action: string) {
  if (!allowed.includes(doc.status)) {
    throw new BadRequestException(`Folder ${doc.cote} is ${doc.status}: cannot ${action}`);
  }
}

/** Throws 400 if the folder is destroyed or restituted. */
export function assertFolderNotGone(doc: { cote: string; status: DocumentStatus }, action: string) {
  if (GONE.includes(doc.status)) throw new BadRequestException(`Folder ${doc.cote} is ${doc.status}: cannot ${action}`);
}

/** Throws 400 unless the box (or room, shelf) is active or damaged, i.e. still physically here. */
export function assertNodeOnHand(node: { cote: string; status: NodeStatus }, action: string) {
  if (node.status !== "active" && node.status !== "damaged") {
    throw new BadRequestException(`${node.cote} is ${node.status}: cannot ${action}`);
  }
}
