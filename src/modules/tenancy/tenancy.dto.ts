import { z } from "zod";

export const SetupDto = z.object({
  name: z.string().min(1),
  slug: z.string().regex(/^[a-z0-9-]+$/),
  adminEmail: z.string().email().toLowerCase(),
  adminName: z.string().min(1),
  adminPassword: z.string().min(10, "at least 10 characters"),
});
export type SetupDto = z.infer<typeof SetupDto>;

export const CreateOrganisationDto = z.object({
  name: z.string().min(1),
  isInternal: z.boolean().default(false),
});
export type CreateOrganisationDto = z.infer<typeof CreateOrganisationDto>;

export const CreateUserDto = z.object({
  email: z.string().email().toLowerCase(),
  fullName: z.string().min(1),
  password: z.string().min(10, "at least 10 characters"),
  role: z.enum(["admin", "archivist", "viewer"]).default("viewer"),
});
export type CreateUserDto = z.infer<typeof CreateUserDto>;

export const GrantAccessDto = z.object({
  userId: z.string().uuid(),
  organisationId: z.string().uuid(),
  level: z.enum(["read", "write", "manage"]).default("read"),
});
export type GrantAccessDto = z.infer<typeof GrantAccessDto>;
