import { join } from "node:path";
import { openDb } from "./db.ts";
import { Bazaar } from "./bazaar.ts";
import { createApp } from "./app.ts";
import { Demo } from "./demo.ts";
import { DB_PATH, EVIDENCE_DIR, loadConfig, loadSecrets } from "./config.ts";

const secrets = loadSecrets();
const bazaar = new Bazaar(openDb(DB_PATH), loadConfig());
const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? "127.0.0.1";
const flag = (name: string, fallback: boolean) => (process.env[name] === undefined ? fallback : process.env[name] !== "0");

const demo = flag("DEMO", true)
  ? new Demo(bazaar, secrets, {
    simArm: flag("DEMO_SIM_ARM", true),
    simVerifier: flag("DEMO_SIM_VERIFIER", true),
    armMillis: Number(process.env.DEMO_ARM_MS ?? 2500),
    seed: Number(process.env.DEMO_SEED ?? 7),
    random: flag("DEMO_RANDOM", false),
  })
  : undefined;
demo?.start();

const server = createApp({
  bazaar,
  operatorToken: secrets.operatorToken,
  staticDir: join(import.meta.dirname, "..", "..", "dashboard"),
  evidenceDir: EVIDENCE_DIR,
  demo,
});

const sweeper = setInterval(() => {
  const n = bazaar.sweep();
  if (n) console.log(`sweep: ${n} job(s) timed out`);
}, 5000);

server.listen(port, host, () => {
  console.log(`A2R-PaymentProtocol listening on http://${host}:${port}`);
  if (demo) console.log(`demo mode: simulated arm ${demo.opts.simArm ? "on" : "off"}, simulated verifier ${demo.opts.simVerifier ? "on" : "off"}`);
});

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => { demo?.stop(); clearInterval(sweeper); server.close(() => process.exit(0)); });
}
