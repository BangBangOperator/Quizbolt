// Checks that Part 1 is finished: the data is there and the public key is locked out.
import "dotenv/config";
import { createClient } from "@supabase/supabase-js";

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env");
  process.exit(1);
}
const opts = { auth: { persistSession: false } };
const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, opts);
let failed = false;
const report = (ok, text) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${text}`);
  if (!ok) failed = true;
};

// 1. data is loaded
const cats = await admin.from("categories").select("slug", { count: "exact" });
report(!cats.error && cats.count === 12, `categories: ${cats.error ? cats.error.message : cats.count} (expected 12)`);

const qs = await admin.from("questions").select("id", { count: "exact", head: true }).eq("active", true);
report(!qs.error && qs.count >= 240, `active questions: ${qs.error ? qs.error.message : qs.count} (expected 240 or more)`);

// 2. every table exists
for (const t of ["profiles", "sessions", "rounds", "scores", "friends", "rooms", "room_members"]) {
  const r = await admin.from(t).select("*", { count: "exact", head: true });
  report(!r.error, `table ${t} exists`);
}

// 3. the public key must NOT be able to read anything
if (!SUPABASE_ANON_KEY) {
  console.log("SKIP  anon-key lock test (add SUPABASE_ANON_KEY to .env to run it)");
} else {
  const anon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, opts);
  const r = await anon.from("questions").select("id").limit(1);
  const locked = Boolean(r.error) || (r.data ?? []).length === 0;
  report(locked, "public (anon) key cannot read questions");
}

console.log(failed ? "\nSomething needs fixing (see FAIL above)." : "\nPart 1 is complete.");
process.exit(failed ? 1 : 0);
