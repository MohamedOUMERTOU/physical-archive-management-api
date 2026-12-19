import "dotenv/config";
import { z } from "zod";

// Environment is validated once at startup: the app refuses to boot with a bad config.
const Env = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().positive().default(3000),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  JWT_EXPIRES_IN: z.string().default("8h"),
});

export const env = Env.parse(process.env);
