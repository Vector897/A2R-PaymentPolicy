import { RateLimiter } from "./guard.ts";
import { createServer, type IncomingMessage, type ServerResponse, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { timingSafeEqual } from "node:crypto";
import { Bazaar, BazaarError } from "./bazaar.ts";
import { verifyLedger } from "./ledger.ts";
import type { Demo } from "./demo.ts";

const MAX_BODY = 8 * 1024 * 1024; // evidence photos are sent as data URLs

export interface AppOptions {
  bazaar: Bazaar;
  operatorToken: string;
  /** Folder with the dashboard's static files. */
  staticDir?: string;
  /** Folder where evidence images are stored. */
  evidenceDir?: string;
  /** Demo mode: agent stand-in, simulated arm and verifier, human takeover desk. */
  demo?: Demo;
}

function isLoopback(req: IncomingMessage): boolean {
  const a = req.socket.remoteAddress ?? "";
  return a === "127.0.0.1" || a === "::1" || a === "::ffff:127.0.0.1";
}

type Handler = (req: IncomingMessage, res: ServerResponse, params: Record<string, string>, url: URL) => Promise<unknown> | unknown;

interface Route { method: string; pattern: RegExp; keys: string[]; handler: Handler }

function route(method: string, path: string, handler: Handler): Route {
  const keys: string[] = [];
  const pattern = new RegExp("^" + path.replace(/:([a-z_]+)/g, (_m, k) => { keys.push(k); return "([^/]+)"; }) + "$");
  return { method, pattern, keys, handler };
}

async function readJson(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new BazaarError(413, "too_large", "request body too large");
    chunks.push(chunk as Buffer);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new BazaarError(400, "bad_json", "body is not valid JSON"); }
}

function bearer(req: IncomingMessage): string | undefined {
  const h = req.headers.authorization;
  return h?.startsWith("Bearer ") ? h.slice(7) : undefined;
}

function sameSecret(a: string | undefined, b: string): boolean {
  if (!a) return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body, null, 2));
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml",
};

export function createApp(opts: AppOptions): Server {
  const bz = opts.bazaar;
  const requireOperator = (req: IncomingMessage) => {
    if (!sameSecret(bearer(req), opts.operatorToken)) throw new BazaarError(401, "bad_operator_token", "operator token missing or invalid");
  };

  const routes: Route[] = [
    route("GET", "/health", () => ({ ok: true, service: "a2r-payment-policy", time: bz.now().toISOString() })),

    // Discovery
    route("GET", "/providers", () => ({ providers: bz.providers() })),
    route("GET", "/policy", () => ({ policy: bz.cfg.policy, evidence_confidence: bz.cfg.evidenceConfidence })),

    // Tasks (created by the payer's agent through the plugin; operator token protects them)
    route("POST", "/tasks", async (req) => {
      requireOperator(req);
      const b = await readJson(req);
      return bz.createTask({ payer: b.payer, description: String(b.description ?? ""), objectType: String(b.object_type ?? ""), budget: Number(b.budget) });
    }),
    route("GET", "/tasks", () => ({ tasks: bz.tasks() })),
    route("GET", "/tasks/:id", (_q, _s, p) => bz.taskContext(p.id)),
    route("GET", "/tasks/:id/recommend", (_q, _s, p) => bz.recommend(p.id)),
    route("POST", "/tasks/:id/scene", async (req, _s, p) => {
      const b = await readJson(req);
      return bz.setScene(bearer(req), p.id, {
        object_type: b.object_type, objects: b.objects, obstacles: b.obstacles,
        path_clear: typeof b.path_clear === "boolean" ? b.path_clear : undefined, notes: b.notes,
      });
    }),

    // Hire: step 1 returns 402 with a quote; step 2 carries X-PAYMENT
    route("POST", "/providers/:id/jobs", async (req, res, p) => {
      const b = await readJson(req);
      const payment = req.headers["x-payment"];
      if (typeof payment !== "string" || !payment) {
        const quote = bz.quote(String(b.task_id ?? ""), p.id, b.action ? String(b.action) : undefined);
        send(res, 402, { error: "payment_required", ...quote });
        return undefined;
      }
      const out = bz.pay(p.id, payment);
      send(res, out.job.state === "PENDING_APPROVAL" ? 202 : 201, out);
      return undefined;
    }),

    // Jobs
    route("GET", "/jobs/next", (req, res, _p, url) => {
      void url;
      const claim = bz.claimNext(bearer(req));
      if (!claim) { res.writeHead(204); res.end(); return undefined; }
      return claim;
    }),
    route("GET", "/jobs", (_q, _s, _p, url) => ({ jobs: bz.jobsByState(url.searchParams.get("state") ?? "PENDING_APPROVAL") })),
    route("GET", "/jobs/awaiting-evidence", (req) => ({ jobs: bz.awaitingEvidence(bearer(req)) })),
    route("GET", "/jobs/:id", (_q, _s, p) => bz.job(p.id)),
    route("POST", "/jobs/:id/approve", async (req, _s, p) => {
      const b = await readJson(req);
      if (b.payer_sig) return bz.approve(p.id, { payerSig: String(b.payer_sig) });
      requireOperator(req);
      return bz.approve(p.id, { operator: true });
    }),
    route("POST", "/jobs/:id/reject", (req, _s, p) => { requireOperator(req); return bz.reject(p.id); }),
    route("POST", "/jobs/:id/report", async (req, _s, p) => {
      const b = await readJson(req);
      if (b.status !== "done" && b.status !== "failed") throw new BazaarError(400, "bad_status", "status must be done or failed");
      return bz.report(bearer(req), p.id, { status: b.status, note: b.note });
    }),
    route("POST", "/jobs/:id/evidence", async (req, _s, p) => {
      const b = await readJson(req);
      bz.authVerifier(bearer(req));
      let imageRef: string | undefined = typeof b.image_ref === "string" ? b.image_ref : undefined;
      if (typeof b.image === "string" && b.image.startsWith("data:image/") && opts.evidenceDir) {
        const m = /^data:image\/(png|jpe?g);base64,(.+)$/.exec(b.image);
        if (!m) throw new BazaarError(400, "bad_image", "image must be a png or jpeg data URL");
        const { writeFile, mkdir } = await import("node:fs/promises");
        await mkdir(opts.evidenceDir, { recursive: true });
        const name = `${p.id}-${Date.now()}.${m[1] === "png" ? "png" : "jpg"}`;
        const bytes = Buffer.from(m[2], "base64");
        await writeFile(join(opts.evidenceDir, name), bytes);
        // The image hash goes into the evidence and the ledger entry, so swapping the file later is detectable.
        const { createHash } = await import("node:crypto");
        imageRef = `/evidence/${name}?sha256=${createHash("sha256").update(bytes).digest("hex")}`;
      }
      return bz.submitEvidence(bearer(req), p.id, {
        done: b.done, confidence: Number(b.confidence), reason: String(b.reason ?? ""), image_ref: imageRef,
      });
    }),
    route("POST", "/jobs/:id/resolve", async (req, _s, p) => {
      requireOperator(req);
      const b = await readJson(req);
      if (b.outcome !== "release" && b.outcome !== "refund") throw new BazaarError(400, "bad_outcome", "outcome must be release or refund");
      return bz.resolve(p.id, b.outcome, String(b.note ?? ""));
    }),

    // Ledger and accounts
    route("GET", "/ledger", () => ({ entries: bz.db.prepare("SELECT * FROM ledger ORDER BY seq").all() })),
    route("GET", "/ledger/verify", () => verifyLedger(bz.db)),
    route("GET", "/accounts", () => ({ accounts: bz.db.prepare("SELECT * FROM accounts ORDER BY kind, id").all() })),

    // Demo mode. The session endpoint hands the operator token only to a browser on this same computer.
    route("GET", "/demo/session", (req) => {
      if (!opts.demo) return { enabled: false };
      if (!isLoopback(req)) throw new BazaarError(403, "local_only", "demo session is only available on this computer");
      return {
        enabled: true, operatorToken: opts.operatorToken, payer: opts.demo.secrets.payer.id,
        simArm: opts.demo.opts.simArm, simVerifier: opts.demo.opts.simVerifier, policy: bz.cfg.policy,
      };
    }),
    route("POST", "/demo/hire", async (req) => {
      requireOperator(req);
      if (!opts.demo) throw new BazaarError(404, "demo_off", "demo mode is off");
      const b = await readJson(req);
      return opts.demo.hire(String(b.task_id), String(b.provider_id), Boolean(b.approved_by_human), b.action ? String(b.action) : undefined);
    }),
    route("POST", "/demo/scene/:id", async (req, _s, p) => {
      requireOperator(req);
      if (!opts.demo) throw new BazaarError(404, "demo_off", "demo mode is off");
      const b = await readJson(req);
      return opts.demo.simulateScene(p.id, Boolean(b.obstacle));
    }),
    route("POST", "/demo/approve/:id", (req, _s, p) => {
      requireOperator(req);
      if (!opts.demo) throw new BazaarError(404, "demo_off", "demo mode is off");
      return opts.demo.approve(p.id);
    }),
    route("POST", "/demo/human/claim", (req, res) => {
      requireOperator(req);
      if (!opts.demo) throw new BazaarError(404, "demo_off", "demo mode is off");
      const claim = opts.demo.humanClaim();
      if (!claim) { res.writeHead(204); res.end(); return undefined; }
      return claim;
    }),
    route("POST", "/demo/human/:id/done", async (req, _s, p) => {
      requireOperator(req);
      if (!opts.demo) throw new BazaarError(404, "demo_off", "demo mode is off");
      const b = await readJson(req);
      return opts.demo.humanDone(p.id, b.placed !== false, String(b.note ?? "placed by the human operator"));
    }),
    route("POST", "/demo/reset", (req) => {
      requireOperator(req);
      if (!opts.demo) throw new BazaarError(404, "demo_off", "demo mode is off");
      opts.demo.world.clear();
      opts.demo.resetSeed();
      bz.resetActivity(30);
      return { ok: true };
    }),

    // Timeline for the dashboard: JSON, or a live stream with ?stream=1
    route("GET", "/events", (req, res, _p, url) => {
      const after = Number(url.searchParams.get("after") ?? 0);
      if (url.searchParams.get("stream") !== "1") return { events: bz.events(after) };
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      for (const e of bz.events(after)) res.write(`data: ${JSON.stringify(e)}\n\n`);
      const off = bz.onEvent((e) => res.write(`data: ${JSON.stringify(e)}\n\n`));
      const ping = setInterval(() => res.write(": ping\n\n"), 15000);
      req.on("close", () => { off(); clearInterval(ping); });
      return undefined;
    }),
  ];

  async function serveStatic(dir: string, urlPath: string, res: ServerResponse): Promise<boolean> {
    const rel = normalize(decodeURIComponent(urlPath)).replace(/^([/\\])+/, "");
    if (rel.includes("..")) return false;
    try {
      const data = await readFile(join(dir, rel || "index.html"));
      res.writeHead(200, { "content-type": MIME[extname(rel || "index.html")] ?? "application/octet-stream" });
      res.end(data);
      return true;
    } catch { return false; }
  }

  const limiter = new RateLimiter(Number(process.env.A2R_RATE_LIMIT ?? 240));
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      if (req.method === "POST" && !limiter.allow(req.socket.remoteAddress ?? "?")) {
        send(res, 429, { error: "rate_limited", message: "too many requests; slow down" });
        return;
      }
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.pattern.exec(url.pathname);
        if (!m) continue;
        const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        const out = await r.handler(req, res, params, url);
        if (out !== undefined && !res.headersSent) send(res, 200, out);
        return;
      }
      if (req.method === "GET" && url.pathname.startsWith("/evidence/") && opts.evidenceDir) {
        if (await serveStatic(opts.evidenceDir, url.pathname.slice("/evidence/".length), res)) return;
      }
      if (req.method === "GET" && opts.staticDir) {
        if (await serveStatic(opts.staticDir, url.pathname, res)) return;
      }
      send(res, 404, { error: "not_found", path: url.pathname });
    } catch (err) {
      if (res.headersSent) { res.end(); return; }
      if (err instanceof BazaarError) send(res, err.status, { error: err.code, message: err.message, details: err.details });
      else { console.error(err); send(res, 500, { error: "internal", message: (err as Error).message }); }
    }
  });
}
