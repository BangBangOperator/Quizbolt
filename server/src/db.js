import { createClient } from "@supabase/supabase-js";

// The one database connection. It uses the secret (service-role) key, which bypasses Row Level
// Security, so it must only ever exist on the server. Later parts add queries to this object.
export function createDb(config) {
  const client = createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return {
    client,
    // A tiny read, used by /health. Same call shape that `npm run verify` already proved works.
    async ping() {
      const { error } = await client.from("categories").select("slug", { count: "exact", head: true });
      return !error;
    },
  };
}
