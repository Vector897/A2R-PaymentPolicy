import { join } from "node:path";
import { openDb } from "./db.ts";
import { Bazaar } from "./bazaar.ts";
import { createApp } from "./app.ts";
import { DB_PATH, EVIDENCE_DIR, loadConfig, loadSecrets } from "./config.ts";

const secrets = loadSecrets();
const bazaar = new Bazaar(openDb(DB_PATH), loadConfig());
const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? "127.0.0.1";

const server = createApp({
  bazaar,
  operatorToken: secrets.operatorToken,
  staticDir: join(import.meta.dirname, "..", "..", "dashboard"),
  evidenceDir: EVIDENCE_DIR,
});

const sweeper = setInterval(() => {
  const n = bazaar.sweep();
  if (n) console.log(`sweep: ${n} job(s) timed out`);
}, 5000);

server.listen(port, host, () => {
  console.log(`RoboBazaar listening on http://${host}:${port}`);
});

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => { clearInterval(sweeper); server.close(() => process.exit(0)); });
}
