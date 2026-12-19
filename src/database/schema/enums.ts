import { pgEnum } from "drizzle-orm/pg-core";

export const userRole = pgEnum("user_role", ["admin", "archivist", "viewer"]);
export const orgStatus = pgEnum("org_status", ["active", "left"]);
export const nodeKind = pgEnum("node_kind", [
  "standard",   // real place: room, shelf, box...
  "virtual",    // "boîte virtuelle" for an item stored without a box (big register on a shelf)
  "transit",    // bureau d'ordre: pieces received, not yet filed
]);
export const nodeStatus = pgEnum("node_status", ["active", "lost", "damaged", "restituted", "destroyed"]);
export const accessLevel = pgEnum("access_level", ["read", "write", "manage"]);
export const fieldDataType = pgEnum("field_data_type", [
  "text", "number", "date", "boolean", "select", "multiselect",
]);
export const documentStatus = pgEnum("document_status", [
  "in_place", "on_loan", "missing", "damaged", "restituted", "destroyed",
]);
export const pieceStatus = pgEnum("piece_status", [
  "missing",    // never given by the client
  "received",   // at the bureau d'ordre, not yet in the folder
  "filed",      // physically in the folder (checked after scanning the box QR)
  "withdrawn",  // left for good (e.g. diploma handed to the student), proof = discharge piece
]);

export const requestType = pgEnum("request_type", [
  "copy", "original", "loan", "destruction", "transfer", "restitution",
]);
export const requestStatus = pgEnum("request_status", [
  "pending", "approved", "rejected", "delivered", "returned", "closed", "cancelled",
]);

export const eventAction = pgEnum("event_action", [
  "created", "updated", "metadata_changed",
  "moved", "copied", "consulted",
  "lent", "returned",
  "request_created", "request_approved", "request_rejected",
  "piece_received", "piece_filed", "piece_withdrawn", "folder_completed",
  "restituted",
  "destruction_proposed", "destruction_approved", "destroyed",
  "incident_reported", "incident_resolved",
]);

export const finalAction = pgEnum("final_action", ["destroy", "keep_forever", "review"]);

export const destructionStatus = pgEnum("destruction_status", [
  "proposed",           // list generated from retention_until <= today, legal_hold = false
  "approved_internal",  // validated by the firm's manager
  "approved_client",    // the organisation (owner of the records) agreed
  "executed",           // physically destroyed, PV issued
  "cancelled",
]);

export const incidentType = pgEnum("incident_type", [
  "lost", "damaged_water", "damaged_fire", "damaged_pests", "damaged_other", "found_again",
]);
export const incidentStatus = pgEnum("incident_status", ["open", "investigating", "resolved", "closed_unresolved"]);

export const inventoryResult = pgEnum("inventory_result", ["found", "misplaced", "missing", "unexpected"]);
