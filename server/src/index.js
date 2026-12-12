import { loadConfig } from "./config.js";
import { createDb } from "./db.js";
import { createApp } from "./app.js";

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const db = createDb(config);
const app = createApp({ db, config });

// Finished or abandoned quiz sessions are deleted after a day, which keeps the free 500 MB database small.
// (Runs shortly after start and every 6 hours; a sleeping free server simply runs it when it wakes.)
const cleanup = () => db.cleanup().catch((err) => console.error("cleanup failed:", err.message));
setTimeout(cleanup, 10_000).unref();
setInterval(cleanup, 6 * 3_600_000).unref();
setInterval(() => app.locals.rooms.sweep(), 10 * 60_000).unref(); // forget expired rooms
app.listen(config.PORT, () => {
  console.log(`Quizbolt server running on http://localhost:${config.PORT}  (try /health)`);
});
