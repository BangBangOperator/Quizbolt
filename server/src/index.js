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

const app = createApp({ db: createDb(config), config });
app.listen(config.PORT, () => {
  console.log(`Quizbolt server running on http://localhost:${config.PORT}  (try /health)`);
});
