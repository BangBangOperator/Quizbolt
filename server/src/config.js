import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3001),
  SUPABASE_URL: z.string().url("SUPABASE_URL must look like https://xxxx.supabase.co"),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(10, "SUPABASE_SERVICE_ROLE_KEY is missing"),
  SUPABASE_JWT_SECRET: z.string().optional(),
  FRONTEND_ORIGIN: z.string().default("http://localhost:5173"),
});

// Reads and checks the environment once, so a typo fails at startup, not in the middle of a request.
export function loadConfig(env = process.env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Bad server configuration:\n${lines.join("\n")}\nCheck server/.env (see .env.example).`);
  }
  const c = parsed.data;
  return {
    ...c,
    SUPABASE_URL: c.SUPABASE_URL.replace(/\/+$/, ""),
    origins: c.FRONTEND_ORIGIN.split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean),
  };
}
