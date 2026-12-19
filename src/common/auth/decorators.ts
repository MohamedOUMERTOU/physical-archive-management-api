import { SetMetadata } from "@nestjs/common";

export type Role = "admin" | "archivist" | "viewer";

export const IS_PUBLIC = "isPublic";
/** Route open without a token (setup, login). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const ROLES = "roles";
/** Route reserved to some roles: @Roles("admin") */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

/** Shortcut for routes that change archive data. Viewers can only read. */
export const CanWrite = () => Roles("admin", "archivist");
