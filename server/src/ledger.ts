import { createHash } from "node:crypto";
import type { DB } from "./db.ts";

export const GENESIS_HASH = "0".repeat(64);
export const MINT = "system:mint";
export const ESCROW = "system:escrow";

export interface LedgerEntry {
  seq: number;
  ts: string;
  from_acct: string;
  to_acct: string;
  amount: number;
  job_id: string | null;
  reason: string;
  evidence_ref: string | null;
  prev_hash: string;
  hash: string;
}

function entryHash(e: Omit<LedgerEntry, "hash">): string {
  const canonical = JSON.stringify([
    e.seq, e.ts, e.from_acct, e.to_acct, e.amount, e.job_id, e.reason, e.evidence_ref, e.prev_hash,
  ]);
  return createHash("sha256").update(canonical).digest("hex");
}

export class InsufficientFunds extends Error {
  constructor(account: string, need: number, have: number) {
    super(`account ${account} has ${have} credits, needs ${need}`);
    this.name = "InsufficientFunds";
  }
}

/**
 * Append one transfer. Must be called inside a transaction (see db.tx).
 * The ledger is append-only: each entry stores the hash of the previous one,
 * so editing or deleting any past row breaks every later hash.
 */
export function transfer(
  db: DB,
  p: { from: string; to: string; amount: number; reason: string; jobId?: string; evidenceRef?: string; now?: Date },
): LedgerEntry {
  if (!Number.isInteger(p.amount) || p.amount <= 0) throw new Error("amount must be a positive integer");
  const from = db.prepare("SELECT id, balance FROM accounts WHERE id = ?").get(p.from) as
    | { id: string; balance: number } | undefined;
  const to = db.prepare("SELECT id FROM accounts WHERE id = ?").get(p.to);
  if (!from) throw new Error(`unknown account ${p.from}`);
  if (!to) throw new Error(`unknown account ${p.to}`);
  if (p.from !== MINT && from.balance < p.amount) throw new InsufficientFunds(p.from, p.amount, from.balance);

  const last = db.prepare("SELECT seq, hash FROM ledger ORDER BY seq DESC LIMIT 1").get() as
    | { seq: number; hash: string } | undefined;
  const base = {
    seq: (last?.seq ?? 0) + 1,
    ts: (p.now ?? new Date()).toISOString(),
    from_acct: p.from,
    to_acct: p.to,
    amount: p.amount,
    job_id: p.jobId ?? null,
    reason: p.reason,
    evidence_ref: p.evidenceRef ?? null,
    prev_hash: last?.hash ?? GENESIS_HASH,
  };
  const entry: LedgerEntry = { ...base, hash: entryHash(base) };

  db.prepare(
    `INSERT INTO ledger (seq, ts, from_acct, to_acct, amount, job_id, reason, evidence_ref, prev_hash, hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(entry.seq, entry.ts, entry.from_acct, entry.to_acct, entry.amount, entry.job_id, entry.reason,
    entry.evidence_ref, entry.prev_hash, entry.hash);
  db.prepare("UPDATE accounts SET balance = balance - ? WHERE id = ?").run(p.amount, p.from);
  db.prepare("UPDATE accounts SET balance = balance + ? WHERE id = ?").run(p.amount, p.to);
  return entry;
}

export interface VerifyResult {
  ok: boolean;
  entries: number;
  problems: string[];
}

/** Recompute every hash and every balance from scratch and compare with what is stored. */
export function verifyLedger(db: DB): VerifyResult {
  const rows = db.prepare("SELECT * FROM ledger ORDER BY seq").all() as unknown as LedgerEntry[];
  const problems: string[] = [];
  const balances = new Map<string, number>();
  let prev = GENESIS_HASH;
  let expectedSeq = 1;

  for (const row of rows) {
    if (row.seq !== expectedSeq) problems.push(`seq ${row.seq}: expected ${expectedSeq} (row missing or inserted)`);
    if (row.prev_hash !== prev) problems.push(`seq ${row.seq}: prev_hash does not match previous entry`);
    const { hash, ...rest } = row;
    if (entryHash(rest) !== hash) problems.push(`seq ${row.seq}: content does not match its hash (edited)`);
    balances.set(row.from_acct, (balances.get(row.from_acct) ?? 0) - row.amount);
    balances.set(row.to_acct, (balances.get(row.to_acct) ?? 0) + row.amount);
    prev = hash;
    expectedSeq = row.seq + 1;
  }

  const accounts = db.prepare("SELECT id, balance FROM accounts").all() as { id: string; balance: number }[];
  for (const a of accounts) {
    const recomputed = balances.get(a.id) ?? 0;
    if (recomputed !== a.balance) problems.push(`account ${a.id}: stored balance ${a.balance}, ledger says ${recomputed}`);
  }
  return { ok: problems.length === 0, entries: rows.length, problems };
}

export function balanceOf(db: DB, account: string): number {
  const row = db.prepare("SELECT balance FROM accounts WHERE id = ?").get(account) as { balance: number } | undefined;
  if (!row) throw new Error(`unknown account ${account}`);
  return row.balance;
}
