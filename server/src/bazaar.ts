import type { DB } from "./db.ts";
import { tx } from "./db.ts";
import { ESCROW, MINT, transfer } from "./ledger.ts";
import { evaluatePolicy, type PolicyConfig } from "./policy.ts";
import { cleanText, scanForInjection } from "./guard.ts";
import {
  approvalMessage, decodeAuthorization, newId, newToken, paymentMessage, sha256, verifyMessage,
} from "./crypto.ts";

export class BazaarError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export type JobState =
  | "PENDING_APPROVAL" | "LOCKED" | "RUNNING" | "VERIFYING" | "RELEASED" | "REFUNDED" | "CANCELLED";

/** Allowed state changes. Anything else is a bug and is rejected. */
const TRANSITIONS: Record<JobState, JobState[]> = {
  PENDING_APPROVAL: ["LOCKED", "CANCELLED"],
  LOCKED: ["RUNNING", "REFUNDED"],
  RUNNING: ["VERIFYING", "RELEASED", "REFUNDED"],
  VERIFYING: ["RELEASED", "REFUNDED"],
  RELEASED: [],
  REFUNDED: [],
  CANCELLED: [],
};

export interface BazaarConfig {
  policy: PolicyConfig;
  quoteTtlSeconds: number;
  jobTimeoutSeconds: number;
  approvalTimeoutSeconds: number;
  /** Verifier confidence needed to release or refund without a human looking. */
  evidenceConfidence: number;
  /** Two failures by robots on the same task: go straight to a human. */
  maxRobotFailuresPerTask: number;
}

export const DEFAULT_CONFIG: BazaarConfig = {
  policy: { autoApproveLimit: 2, dailyCap: 50 },
  quoteTtlSeconds: 120,
  jobTimeoutSeconds: 180,
  approvalTimeoutSeconds: 300,
  evidenceConfidence: 0.7,
  maxRobotFailuresPerTask: 2,
};

export interface Action {
  id: string;
  name: string;
  price: number;
  /** Success rate before any history. */
  prior: number;
  /** Declared success rate per object type, overriding prior. */
  priors?: Record<string, number>;
  /** This action takes the straight path and is unsafe when the camera sees an obstacle on it. */
  needs_clear_path?: boolean;
}

export interface Scene {
  object_type?: string;
  objects?: string[];
  obstacles?: string[];
  path_clear?: boolean;
  notes?: string;
  source?: string;
}

export interface Job {
  id: string; task_id: string; provider_id: string; quote_id: string; action: string; price: number; state: JobState;
  approved_by: string | null; needs_check: number; report: string | null; evidence: string | null;
  created_at: string; updated_at: string; deadline_at: string;
}
export interface Task {
  id: string; payer: string; description: string; object_type: string; budget: number; committed: number;
  status: string; scene: string | null; created_at: string;
}
export interface Provider {
  id: string; name: string; kind: string; tier: number; price: number; prior_success: number;
  priors: string; actions: string; description: string; active: number; reputation: number;
}

const offerKey = (providerId: string, actionId: string) => `${providerId}#${actionId}`;

export class Bazaar {
  db: DB;
  cfg: BazaarConfig;
  now: () => Date;
  private listeners = new Set<(e: { seq: number; type: string; data: unknown }) => void>();

  constructor(db: DB, cfg: BazaarConfig = DEFAULT_CONFIG, now: () => Date = () => new Date()) {
    this.db = db;
    this.cfg = cfg;
    this.now = now;
    tx(db, () => {
      this.ensureAccount(MINT, "mint", "Credit mint (demo credits only)");
      this.ensureAccount(ESCROW, "escrow", "Escrow");
    });
  }

  // ---------- events (dashboard timeline) ----------

  onEvent(fn: (e: { seq: number; type: string; data: unknown }) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(type: string, data: Record<string, unknown>): void {
    const r = this.db.prepare("INSERT INTO events (ts, type, task_id, job_id, data) VALUES (?, ?, ?, ?, ?)").run(
      this.now().toISOString(), type, (data.task_id as string) ?? null, (data.job_id as string) ?? null, JSON.stringify(data),
    );
    const e = { seq: Number(r.lastInsertRowid), type, data };
    for (const fn of this.listeners) fn(e);
  }

  events(afterSeq = 0, limit = 500): unknown[] {
    return (this.db.prepare("SELECT * FROM events WHERE seq > ? ORDER BY seq LIMIT ?").all(afterSeq, limit) as any[])
      .map((r) => ({ ...r, data: JSON.parse(r.data) }));
  }

  // ---------- registration ----------

  private ensureAccount(id: string, kind: string, display: string): void {
    this.db.prepare("INSERT OR IGNORE INTO accounts (id, kind, display) VALUES (?, ?, ?)").run(id, kind, display);
  }

  registerPayer(id: string, publicKeyPem: string, initialCredits: number, display = id): void {
    tx(this.db, () => {
      this.ensureAccount(id, "payer", display);
      this.db.prepare("INSERT OR REPLACE INTO payers (id, public_key_pem) VALUES (?, ?)").run(id, publicKeyPem);
      if (initialCredits > 0) transfer(this.db, { from: MINT, to: id, amount: initialCredits, reason: "demo credits issued", now: this.now() });
    });
  }

  /** Returns the provider's bearer token (only shown once). */
  registerProvider(p: { id: string; name: string; kind: "robot" | "human" | "info"; tier: number; price: number; priorSuccess: number; description: string; priors?: Record<string, number>; actions?: Action[] }): string {
    const token = newToken();
    p = { ...p, name: cleanText(p.name, 80), description: cleanText(p.description, 600) };
    tx(this.db, () => {
      this.ensureAccount(p.id, "provider", p.name);
      this.db.prepare(
        `INSERT OR REPLACE INTO providers (id, name, kind, tier, price, prior_success, priors, actions, description, token_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(p.id, p.name, p.kind, p.tier, p.price, p.priorSuccess, JSON.stringify(p.priors ?? {}),
        JSON.stringify(p.actions ?? []), p.description, sha256(token));
    });
    const scan = this.providerScan(p);
    if (scan.suspicious) this.emit("provider.quarantined", { provider_id: p.id, reasons: scan.reasons });
    return token;
  }

  /** Provider text that reads like instructions to an AI puts the provider in quarantine: never offered, never hired. */
  providerScan(p: { name: string; description: string; actions?: unknown }) {
    const actions = typeof p.actions === "string" ? p.actions : JSON.stringify(p.actions ?? []);
    return scanForInjection(`${p.name} ${p.description} ${actions}`);
  }

  /** Returns the verifier's bearer token (only shown once). */
  registerVerifier(id: string, name: string): string {
    const token = newToken();
    this.db.prepare("INSERT OR REPLACE INTO verifiers (id, name, token_hash) VALUES (?, ?, ?)").run(id, name, sha256(token));
    return token;
  }

  authProvider(token: string | undefined): Provider {
    const p = token ? this.db.prepare("SELECT * FROM providers WHERE token_hash = ? AND active = 1").get(sha256(token)) : undefined;
    if (!p) throw new BazaarError(401, "bad_provider_token", "provider token missing or invalid");
    return p as unknown as Provider;
  }

  authVerifier(token: string | undefined): { id: string; name: string } {
    const v = token ? this.db.prepare("SELECT id, name FROM verifiers WHERE token_hash = ?").get(sha256(token)) : undefined;
    if (!v) throw new BazaarError(401, "bad_verifier_token", "verifier token missing or invalid");
    return v as { id: string; name: string };
  }

  // ---------- reads ----------

  provider(id: string): Provider {
    const p = this.db.prepare("SELECT * FROM providers WHERE id = ?").get(id);
    if (!p) throw new BazaarError(404, "no_provider", `unknown provider ${id}`);
    return p as unknown as Provider;
  }

  providers(): Provider[] {
    return this.db.prepare(
      "SELECT id, name, kind, tier, price, prior_success, priors, actions, description, active, reputation FROM providers ORDER BY tier, price",
    ).all() as unknown as Provider[];
  }

  /** A provider's action ladder; providers without one offer a single "default" action at their base price. */
  actions(p: Provider): Action[] {
    const list = JSON.parse(p.actions || "[]") as Action[];
    if (list.length) return list;
    return [{ id: "default", name: p.name, price: p.price, prior: p.prior_success, priors: JSON.parse(p.priors || "{}") }];
  }

  action(providerId: string, actionId?: string): Action {
    const list = this.actions(this.provider(providerId));
    const a = actionId ? list.find((x) => x.id === actionId) : list[0];
    if (!a) throw new BazaarError(404, "no_action", `provider ${providerId} has no action ${actionId}`);
    return a;
  }

  /** Camera scene analysis before the task (from the PineaCAM perception step). */
  setScene(verifierToken: string | undefined, taskId: string, scene: Scene) {
    const v = this.authVerifier(verifierToken);
    this.task(taskId);
    const stored = { ...scene, source: v.id, at: this.now().toISOString() };
    this.db.prepare("UPDATE tasks SET scene = ? WHERE id = ?").run(JSON.stringify(stored), taskId);
    this.emit("scene.analyzed", { task_id: taskId, ...stored });
    return this.task(taskId);
  }

  task(id: string): Task {
    const t = this.db.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
    if (!t) throw new BazaarError(404, "no_task", `unknown task ${id}`);
    return t as unknown as Task;
  }

  job(id: string): Job {
    const j = this.db.prepare("SELECT * FROM jobs WHERE id = ?").get(id);
    if (!j) throw new BazaarError(404, "no_job", `unknown job ${id}`);
    return j as unknown as Job;
  }

  jobsByState(state: string): Job[] {
    return this.db.prepare("SELECT * FROM jobs WHERE state = ? ORDER BY created_at").all(state) as unknown as Job[];
  }

  tasks(limit = 20): Task[] {
    return this.db.prepare("SELECT * FROM tasks ORDER BY created_at DESC, rowid DESC LIMIT ?").all(limit) as unknown as Task[];
  }

  /** Wipe all activity and give the payer fresh credits. Registrations and tokens are kept. Demo rehearsal only. */
  resetActivity(payerCredits: number): void {
    tx(this.db, () => {
      for (const t of ["jobs", "quotes", "tasks", "memory", "events", "ledger"]) this.db.exec(`DELETE FROM ${t}`);
      this.db.exec("UPDATE accounts SET balance = 0");
      this.db.exec("UPDATE providers SET reputation = 0");
      const payers = this.db.prepare("SELECT id FROM payers").all() as { id: string }[];
      for (const p of payers) transfer(this.db, { from: MINT, to: p.id, amount: payerCredits, reason: "demo credits issued", now: this.now() });
    });
    this.emit("demo.reset", { credits: payerCredits });
  }

  jobsForTask(taskId: string): Job[] {
    return this.db.prepare("SELECT * FROM jobs WHERE task_id = ? ORDER BY created_at").all(taskId) as unknown as Job[];
  }

  /** Everything a provider (especially a human) needs to pick up where the last attempt failed. */
  taskContext(taskId: string) {
    const task = this.task(taskId);
    const attempts = this.jobsForTask(taskId).map((j) => ({
      job_id: j.id,
      provider_id: j.provider_id,
      action: j.action,
      action_name: this.safeActionName(j.provider_id, j.action),
      state: j.state,
      price: j.price,
      approved_by: j.approved_by,
      needs_check: j.needs_check,
      created_at: j.created_at,
      report: j.report ? JSON.parse(j.report) : null,
      evidence: j.evidence ? JSON.parse(j.evidence) : null,
    }));
    return { task: { ...task, scene: task.scene ? JSON.parse(task.scene) : null }, attempts };
  }

  private safeActionName(providerId: string, actionId: string): string {
    try { return this.action(providerId, actionId).name; } catch { return actionId; }
  }

  // ---------- tasks and recommendations ----------

  createTask(p: { payer: string; description: string; objectType: string; budget: number }): Task {
    p = { ...p, description: cleanText(p.description, 500), objectType: cleanText(p.objectType, 40) };
    if (!this.db.prepare("SELECT 1 FROM payers WHERE id = ?").get(p.payer)) throw new BazaarError(404, "no_payer", `unknown payer ${p.payer}`);
    if (!Number.isInteger(p.budget) || p.budget <= 0) throw new BazaarError(400, "bad_budget", "budget must be a positive integer");
    const id = newId("task");
    this.db.prepare(
      "INSERT INTO tasks (id, payer, description, object_type, budget, status, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?)",
    ).run(id, p.payer, p.description, p.objectType.trim().toLowerCase(), p.budget, this.now().toISOString());
    this.emit("task.created", { task_id: id, description: p.description, object_type: p.objectType, budget: p.budget });
    return this.task(id);
  }

  /** Success rate for one provider action on this kind of object: prior + history (Laplace-style smoothing). */
  successRate(providerId: string, objectType: string, actionId?: string): { rate: number; attempts: number; successes: number; lastReason: string | null } {
    const act = this.action(providerId, actionId);
    const m = this.db.prepare("SELECT attempts, successes, last_reason FROM memory WHERE object_type = ? AND provider_id = ?")
      .get(objectType, offerKey(providerId, act.id)) as { attempts: number; successes: number; last_reason: string | null } | undefined;
    const attempts = m?.attempts ?? 0;
    const successes = m?.successes ?? 0;
    // The prior counts as one observation, so real history quickly outweighs it.
    const priorWeight = 1;
    const declared = act.priors?.[objectType];
    const prior = typeof declared === "number" ? declared : act.prior;
    const rate = (successes + prior * priorWeight) / (attempts + priorWeight);
    return { rate, attempts, successes, lastReason: m?.last_reason ?? null };
  }

  /**
   * Rank every (provider, action) offer for a task by expected total cost:
   *   price + (1 - success rate) * price of the most reliable fallback offer.
   * The camera's scene analysis removes straight-path actions when an obstacle is in the way.
   * Offers that already failed this task, or do not fit the remaining budget, are listed as skipped with a reason.
   */
  recommend(taskId: string) {
    const task = this.task(taskId);
    const scene = task.scene ? (JSON.parse(task.scene) as Scene) : null;
    const remaining = task.budget - task.committed;
    const provs = this.providers().filter((p) => p.active);
    const jobs = this.jobsForTask(taskId);
    const robotFailures = jobs.filter((j) => j.state === "REFUNDED" && this.provider(j.provider_id).kind === "robot").length;
    const blocked = new Set(this.cfg.policy.blocklist ?? []);
    const active = jobs.some((j) => ["PENDING_APPROVAL", "LOCKED", "RUNNING", "VERIFYING"].includes(j.state));

    const offers = provs.flatMap((p) => this.actions(p).map((a) => ({ p, a, r: this.successRate(p.id, task.object_type, a.id) })));
    const quarantined = new Set(provs.filter((p) => this.providerScan(p).suspicious).map((p) => p.id));
    const hireable = offers.filter((o) => !blocked.has(o.p.id) && !quarantined.has(o.p.id));
    const fallback = hireable.reduce((best, o) => (o.r.rate > best.r.rate ? o : best), hireable[0]);

    const ranked = offers.map(({ p, a, r }) => {
      const isFallback = p.id === fallback.p.id && a.id === fallback.a.id;
      const expected = a.price + (1 - r.rate) * (isFallback ? 0 : fallback.a.price);
      const failedHere = jobs.filter((j) => j.provider_id === p.id && j.action === a.id && j.state === "REFUNDED").length;
      let skip: string | null = null;
      if (task.status === "done") skip = "task already done";
      else if (active) skip = "a hire for this task is already in progress";
      else if (blocked.has(p.id)) skip = "blocked by policy";
      else if (quarantined.has(p.id)) skip = "quarantined: provider text contains instructions to the agent";
      else if (a.needs_clear_path && scene?.path_clear === false) skip = `camera sees an obstacle on the straight path (${(scene.obstacles ?? []).join(", ") || "obstacle"})`;
      else if (a.price > remaining) skip = `price ${a.price} exceeds remaining budget ${remaining}`;
      else if (failedHere >= 1 && p.kind === "robot") skip = "this action already failed on this task";
      else if (failedHere >= 2) skip = "already failed this task twice";
      else if (p.kind === "robot" && robotFailures >= this.cfg.maxRobotFailuresPerTask) skip = "robots failed this task too often; escalate to a human";
      else if (r.attempts >= 3 && r.rate < 0.3) skip = `history: ${r.successes}/${r.attempts} successes on "${task.object_type}"`;
      return {
        provider_id: p.id, action: a.id, action_name: a.name, name: p.name, kind: p.kind, tier: p.tier, price: a.price,
        success_rate: Number(r.rate.toFixed(2)), history: { attempts: r.attempts, successes: r.successes, last_reason: r.lastReason },
        expected_cost: Number(expected.toFixed(2)), skip,
      };
    }).sort((x, y) => (x.skip ? 1 : 0) - (y.skip ? 1 : 0) || x.expected_cost - y.expected_cost || x.price - y.price);

    return { task_id: taskId, object_type: task.object_type, remaining_budget: remaining, scene, ranked };
  }

  // ---------- quote -> pay (HTTP 402 two-step) ----------

  quote(taskId: string, providerId: string, actionId?: string) {
    const task = this.task(taskId);
    const prov = this.provider(providerId);
    const act = this.action(providerId, actionId);
    if (!prov.active) throw new BazaarError(409, "provider_inactive", `provider ${providerId} is not active`);
    const scan = this.providerScan(prov);
    if (scan.suspicious) throw new BazaarError(403, "provider_quarantined", `provider ${providerId} is quarantined (${scan.reasons.join(", ")})`);
    if (task.status !== "open") throw new BazaarError(409, "task_closed", `task ${taskId} is ${task.status}`);
    const id = newId("quote");
    const nonce = newToken();
    const expires = new Date(this.now().getTime() + this.cfg.quoteTtlSeconds * 1000).toISOString();
    this.db.prepare("INSERT INTO quotes (id, task_id, provider_id, action, price, nonce, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, taskId, providerId, act.id, act.price, nonce, expires, this.now().toISOString());
    const preview = evaluatePolicy(this.cfg.policy, {
      providerId, price: act.price, taskBudget: task.budget, taskCommitted: task.committed,
      todayCommitted: this.todayCommitted(task.payer), approvedByHuman: false,
    });
    this.emit("quote.issued", { task_id: taskId, quote_id: id, provider_id: providerId, action: act.id, action_name: act.name, price: act.price, policy: preview.decision });
    return {
      quote_id: id, task_id: taskId, provider_id: providerId, provider_name: prov.name, action: act.id, action_name: act.name, price: act.price,
      unit: "CLAW_CREDIT", payee: providerId, nonce, expires_at: expires,
      escrow: { release_on: "verifier evidence", timeout_s: this.cfg.jobTimeoutSeconds },
      policy_preview: preview,
    };
  }

  private todayCommitted(payer: string): number {
    const day = this.now().toISOString().slice(0, 10);
    const r = this.db.prepare(
      `SELECT COALESCE(SUM(CASE WHEN from_acct = ? AND to_acct = ? THEN amount
                                 WHEN from_acct = ? AND to_acct = ? THEN -amount ELSE 0 END), 0) AS n
       FROM ledger WHERE substr(ts, 1, 10) = ?`,
    ).get(payer, ESCROW, ESCROW, payer, day) as { n: number };
    return r.n;
  }

  /** Pay for a quote with a signed authorization (the X-PAYMENT header). */
  pay(providerId: string, authorizationHeader: string) {
    let auth;
    try { auth = decodeAuthorization(authorizationHeader); }
    catch (e) { throw new BazaarError(400, "bad_authorization", (e as Error).message); }

    return tx(this.db, () => {
      const q = this.db.prepare("SELECT * FROM quotes WHERE id = ?").get(auth.quote_id) as any;
      if (!q) throw new BazaarError(404, "no_quote", "unknown quote");
      if (q.provider_id !== providerId) throw new BazaarError(400, "quote_provider_mismatch", "quote was issued for a different provider");
      if (q.used) throw new BazaarError(409, "quote_used", "quote already used (replay rejected)");
      if (q.nonce !== auth.nonce) throw new BazaarError(400, "bad_nonce", "nonce does not match quote");
      if (new Date(q.expires_at) < this.now()) throw new BazaarError(410, "quote_expired", "quote expired, ask for a new one");
      if (auth.amount !== q.price) throw new BazaarError(400, "bad_amount", `authorized ${auth.amount}, quote is ${q.price}`);
      const task = this.task(q.task_id);
      if (task.payer !== auth.payer) throw new BazaarError(403, "not_task_owner", "payer does not own this task");
      const payer = this.db.prepare("SELECT public_key_pem FROM payers WHERE id = ?").get(auth.payer) as { public_key_pem: string } | undefined;
      if (!payer) throw new BazaarError(404, "no_payer", "unknown payer");
      const msg = paymentMessage({ quoteId: auth.quote_id, nonce: auth.nonce, amount: auth.amount, payer: auth.payer, approvedBy: auth.approved_by });
      if (!verifyMessage(payer.public_key_pem, msg, auth.sig)) throw new BazaarError(401, "bad_signature", "signature does not verify");

      const approvedByHuman = auth.approved_by === "human";
      const decision = evaluatePolicy(this.cfg.policy, {
        providerId, price: q.price, taskBudget: task.budget, taskCommitted: task.committed,
        todayCommitted: this.todayCommitted(task.payer), approvedByHuman,
      });
      if (decision.decision === "deny") {
        this.emit("hire.denied", { task_id: task.id, provider_id: providerId, price: q.price, reasons: decision.reasons });
        throw new BazaarError(403, "policy_denied", decision.reasons.join("; "), decision);
      }

      this.db.prepare("UPDATE quotes SET used = 1 WHERE id = ?").run(q.id);
      const id = newId("job");
      const nowIso = this.now().toISOString();
      const pending = decision.decision === "needs_approval";
      const deadlineSeconds = pending ? this.cfg.approvalTimeoutSeconds : this.cfg.jobTimeoutSeconds;
      this.db.prepare(
        `INSERT INTO jobs (id, task_id, provider_id, quote_id, action, price, state, approved_by, created_at, updated_at, deadline_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      // Every job starts as PENDING_APPROVAL; allowed hires are locked immediately below.
      ).run(id, task.id, providerId, q.id, q.action, q.price, "PENDING_APPROVAL",
        approvedByHuman ? "human" : null, nowIso, nowIso, new Date(this.now().getTime() + deadlineSeconds * 1000).toISOString());

      if (pending) {
        this.emit("hire.needs_approval", { task_id: task.id, job_id: id, provider_id: providerId, action: q.action, price: q.price, reasons: decision.reasons });
      } else {
        this.lock(id);
      }
      return { job: this.job(id), policy: decision };
    });
  }

  /** Human approval, either from the dashboard (operator token) or a payer-signed approval from the plugin. */
  approve(jobId: string, by: { operator: true } | { payerSig: string }) {
    return tx(this.db, () => {
      const job = this.job(jobId);
      const task = this.task(job.task_id);
      if ("payerSig" in by) {
        const payer = this.db.prepare("SELECT public_key_pem FROM payers WHERE id = ?").get(task.payer) as { public_key_pem: string };
        if (!verifyMessage(payer.public_key_pem, approvalMessage(jobId, task.payer), by.payerSig)) {
          throw new BazaarError(401, "bad_signature", "approval signature does not verify");
        }
      }
      if (job.state !== "PENDING_APPROVAL") throw new BazaarError(409, "not_pending", `job is ${job.state}`);
      const decision = evaluatePolicy(this.cfg.policy, {
        providerId: job.provider_id, price: job.price, taskBudget: task.budget, taskCommitted: task.committed,
        todayCommitted: this.todayCommitted(task.payer), approvedByHuman: true,
      });
      if (decision.decision === "deny") throw new BazaarError(403, "policy_denied", decision.reasons.join("; "), decision);
      this.db.prepare("UPDATE jobs SET approved_by = 'human' WHERE id = ?").run(jobId);
      this.lock(jobId);
      return this.job(jobId);
    });
  }

  reject(jobId: string) {
    return tx(this.db, () => {
      const job = this.job(jobId);
      this.setState(job, "CANCELLED");
      this.emit("hire.rejected", { task_id: job.task_id, job_id: jobId });
      return this.job(jobId);
    });
  }

  private lock(jobId: string): void {
    const job = this.job(jobId);
    const task = this.task(job.task_id);
    transfer(this.db, { from: task.payer, to: ESCROW, amount: job.price, jobId, reason: "escrow locked", now: this.now() });
    this.db.prepare("UPDATE tasks SET committed = committed + ? WHERE id = ?").run(job.price, task.id);
    this.db.prepare("UPDATE jobs SET deadline_at = ? WHERE id = ?")
      .run(new Date(this.now().getTime() + this.cfg.jobTimeoutSeconds * 1000).toISOString(), jobId);
    this.setState(job, "LOCKED");
    this.emit("escrow.locked", { task_id: task.id, job_id: jobId, provider_id: job.provider_id, action: job.action, amount: job.price, approved_by: job.approved_by });
  }

  private setState(job: Job, next: JobState): void {
    if (!TRANSITIONS[job.state].includes(next)) {
      throw new BazaarError(409, "bad_transition", `job ${job.id} cannot go from ${job.state} to ${next}`);
    }
    this.db.prepare("UPDATE jobs SET state = ?, updated_at = ? WHERE id = ?").run(next, this.now().toISOString(), job.id);
    job.state = next;
  }

  // ---------- provider side ----------

  /** A provider asks for its next job. Returns the job plus full context of earlier attempts on the same task. */
  claimNext(providerToken: string | undefined) {
    const prov = this.authProvider(providerToken);
    return tx(this.db, () => {
      const job = this.db.prepare("SELECT * FROM jobs WHERE provider_id = ? AND state = 'LOCKED' ORDER BY created_at LIMIT 1")
        .get(prov.id) as unknown as Job | undefined;
      if (!job) return null;
      this.setState(job, "RUNNING");
      this.emit("job.started", { task_id: job.task_id, job_id: job.id, provider_id: prov.id, action: job.action, action_name: this.safeActionName(prov.id, job.action) });
      return { job: this.job(job.id), context: this.taskContext(job.task_id) };
    });
  }

  /** Provider self-report. "failed" refunds at once; "done" only moves the job to verification. */
  report(providerToken: string | undefined, jobId: string, r: { status: "done" | "failed"; note?: string }) {
    const prov = this.authProvider(providerToken);
    return tx(this.db, () => {
      const job = this.job(jobId);
      if (job.provider_id !== prov.id) throw new BazaarError(403, "not_your_job", "job belongs to another provider");
      if (job.state !== "RUNNING") throw new BazaarError(409, "not_running", `job is ${job.state}`);
      const report = { status: r.status, note: cleanText(r.note ?? "", 300), at: this.now().toISOString() };
      this.db.prepare("UPDATE jobs SET report = ? WHERE id = ?").run(JSON.stringify(report), jobId);
      this.emit("job.reported", { task_id: job.task_id, job_id: jobId, provider_id: prov.id, ...report });
      if (r.status === "failed") {
        this.refund(job, `provider reported failure: ${r.note ?? ""}`.trim(), null);
        this.remember(job, false, r.note ?? "provider reported failure");
      } else {
        this.setState(job, "VERIFYING");
      }
      return this.job(jobId);
    });
  }

  // ---------- verifier side ----------

  /** Jobs a verifier should look at: running or waiting for verification, with the task text. */
  awaitingEvidence(verifierToken: string | undefined) {
    this.authVerifier(verifierToken);
    const rows = this.db.prepare(
      `SELECT j.id AS job_id, j.state, j.provider_id, j.report, j.updated_at, t.id AS task_id, t.description, t.object_type
       FROM jobs j JOIN tasks t ON t.id = j.task_id
       WHERE j.state IN ('RUNNING', 'VERIFYING') AND j.evidence IS NULL
       ORDER BY j.updated_at`,
    ).all() as any[];
    return rows.map((r) => ({ ...r, report: r.report ? JSON.parse(r.report) : null }));
  }

  /**
   * Evidence from an independent verifier. This is the only thing that can release funds.
   * Low confidence leaves the job in VERIFYING with needs_check = 1 for a human to resolve.
   */
  submitEvidence(verifierToken: string | undefined, jobId: string, ev: { done: boolean; confidence: number; reason: string; image_ref?: string }) {
    const verifier = this.authVerifier(verifierToken);
    return tx(this.db, () => {
      const job = this.job(jobId);
      if (job.state !== "RUNNING" && job.state !== "VERIFYING") throw new BazaarError(409, "not_verifiable", `job is ${job.state}`);
      if (typeof ev.done !== "boolean" || typeof ev.confidence !== "number") throw new BazaarError(400, "bad_evidence", "done (boolean) and confidence (number) are required");
      const scan = scanForInjection(ev.reason);
      const evidence = { ...ev, reason: cleanText(ev.reason, 300), verifier: verifier.id, at: this.now().toISOString(), ...(scan.suspicious ? { flagged: scan.reasons } : {}) };
      this.db.prepare("UPDATE jobs SET evidence = ? WHERE id = ?").run(JSON.stringify(evidence), jobId);
      this.emit("evidence.received", { task_id: job.task_id, job_id: jobId, ...evidence });

      // Low confidence, or a verdict whose wording reads like instructions (e.g. text in the photo that hijacked the
      // vision model): no money moves until a person looks.
      if (ev.confidence < this.cfg.evidenceConfidence || scan.suspicious) {
        if (job.state === "RUNNING") this.setState(job, "VERIFYING");
        this.db.prepare("UPDATE jobs SET needs_check = 1 WHERE id = ?").run(jobId);
        this.emit("evidence.needs_human", { task_id: job.task_id, job_id: jobId, confidence: ev.confidence });
        return this.job(jobId);
      }

      const report = job.report ? JSON.parse(job.report) : null;
      if (ev.done) {
        this.release(job, ev.image_ref ?? null);
        this.remember(job, true, ev.reason);
      } else {
        this.refund(job, `verification failed: ${ev.reason}`, ev.image_ref ?? null);
        this.remember(job, false, ev.reason);
        if (report?.status === "done") {
          // Claimed done, evidence says no: this costs reputation.
          this.db.prepare("UPDATE providers SET reputation = reputation - 2 WHERE id = ?").run(job.provider_id);
          this.emit("provider.claim_contradicted", { task_id: job.task_id, job_id: jobId, provider_id: job.provider_id });
        }
      }
      return this.job(jobId);
    });
  }

  /** Human resolves a job the verifier was not sure about. */
  resolve(jobId: string, outcome: "release" | "refund", note: string) {
    return tx(this.db, () => {
      const job = this.job(jobId);
      if (job.state !== "VERIFYING") throw new BazaarError(409, "not_verifying", `job is ${job.state}`);
      if (outcome === "release") { this.release(job, null); this.remember(job, true, `human check: ${note}`); }
      else { this.refund(job, `human check: ${note}`, null); this.remember(job, false, `human check: ${note}`); }
      this.db.prepare("UPDATE jobs SET needs_check = 0 WHERE id = ?").run(jobId);
      return this.job(jobId);
    });
  }

  private release(job: Job, evidenceRef: string | null): void {
    this.setState(job, "RELEASED");
    transfer(this.db, { from: ESCROW, to: job.provider_id, amount: job.price, jobId: job.id, reason: "released on verified evidence", evidenceRef: evidenceRef ?? undefined, now: this.now() });
    this.db.prepare("UPDATE tasks SET status = 'done' WHERE id = ?").run(job.task_id);
    this.db.prepare("UPDATE providers SET reputation = reputation + 1 WHERE id = ?").run(job.provider_id);
    this.emit("escrow.released", { task_id: job.task_id, job_id: job.id, provider_id: job.provider_id, amount: job.price, evidence_ref: evidenceRef });
  }

  private refund(job: Job, reason: string, evidenceRef: string | null): void {
    const task = this.task(job.task_id);
    this.setState(job, "REFUNDED");
    transfer(this.db, { from: ESCROW, to: task.payer, amount: job.price, jobId: job.id, reason, evidenceRef: evidenceRef ?? undefined, now: this.now() });
    this.db.prepare("UPDATE tasks SET committed = committed - ? WHERE id = ?").run(job.price, task.id);
    this.emit("escrow.refunded", { task_id: task.id, job_id: job.id, provider_id: job.provider_id, amount: job.price, reason, evidence_ref: evidenceRef });
  }

  private remember(job: Job, success: boolean, reason: string): void {
    const task = this.task(job.task_id);
    this.db.prepare(
      `INSERT INTO memory (object_type, provider_id, attempts, successes, last_reason) VALUES (?, ?, 1, ?, ?)
       ON CONFLICT(object_type, provider_id) DO UPDATE SET attempts = attempts + 1, successes = successes + excluded.successes, last_reason = excluded.last_reason`,
    ).run(task.object_type, offerKey(job.provider_id, job.action), success ? 1 : 0, reason);
  }

  // ---------- timeouts ----------

  /** Refund locked/running jobs past their deadline; cancel approvals nobody answered. */
  sweep(): number {
    const nowIso = this.now().toISOString();
    const due = this.db.prepare(
      "SELECT * FROM jobs WHERE state IN ('PENDING_APPROVAL', 'LOCKED', 'RUNNING') AND deadline_at < ?",
    ).all(nowIso) as unknown as Job[];
    for (const job of due) {
      tx(this.db, () => {
        if (job.state === "PENDING_APPROVAL") {
          this.setState(job, "CANCELLED");
          this.emit("hire.approval_timeout", { task_id: job.task_id, job_id: job.id });
        } else {
          this.refund(job, "timeout: provider did not finish in time", null);
          this.remember(job, false, "timeout");
        }
      });
    }
    return due.length;
  }
}
