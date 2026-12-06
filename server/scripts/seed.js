// Loads the categories and questions into Supabase.
//   npm run seed:dry   checks the data and prints a summary, no database needed
//   npm run seed       does the same, then writes to Supabase (safe to run again)
import "dotenv/config";
import { buildRows, check } from "./rows.js";

const dry = process.argv.includes("--dry");
const { categories, questions } = buildRows();

const problems = check({ categories, questions });
if (problems.length) {
  console.error("The question bank has problems:\n- " + problems.join("\n- "));
  process.exit(1);
}

console.log(`Bank looks good: ${categories.length} categories, ${questions.length} questions.`);
for (const c of categories) console.log(`  ${c.emoji} ${c.name.padEnd(11)} ${questions.filter((q) => q.category_slug === c.slug).length}`);

if (dry) {
  console.log("\nDry run: nothing was written.");
  process.exit(0);
}

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("\nMissing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Copy .env.example to .env and fill it in.");
  process.exit(1);
}

const { createClient } = await import("@supabase/supabase-js");
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

async function upsert(table, rows, onConflict) {
  // 100 rows per request keeps each call small. `active` is not sent, so a question you
  // hid by hand stays hidden when you seed again.
  for (let i = 0; i < rows.length; i += 100) {
    const { error } = await db.from(table).upsert(rows.slice(i, i + 100), { onConflict });
    if (error) {
      console.error(`\nWriting ${table} failed: ${error.message}`);
      if (/relation .* does not exist|schema cache/i.test(error.message)) console.error("Did you run supabase/schema.sql in the SQL Editor first?");
      process.exit(1);
    }
  }
  console.log(`Wrote ${rows.length} rows to ${table}.`);
}

await upsert("categories", categories, "slug"); // categories first: questions point at them
await upsert("questions", questions, "id");
console.log("\nDone. Run `npm run verify` to double-check.");
