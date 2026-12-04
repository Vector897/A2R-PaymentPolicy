import { DatabaseSync } from "node:sqlite";

export type DB = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  id       TEXT PRIMARY KEY,
  kind     TEXT NOT NULL,              -- payer | provider | escrow | mint
  display  TEXT NOT NULL,
  balance  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS ledger (
  seq          INTEGER PRIMARY KEY,
  ts           TEXT NOT NULL,
  from_acct    TEXT NOT NULL,
  to_acct      TEXT NOT NULL,
  amount       INTEGER NOT NULL CHECK (amount > 0),
  job_id       TEXT,
  reason       TEXT NOT NULL,
  evidence_ref TEXT,
  prev_hash    TEXT NOT NULL,
  hash         TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payers (
  id             TEXT PRIMARY KEY,     -- account id
  public_key_pem TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS providers (
  id           TEXT PRIMARY KEY,       -- account id
  name         TEXT NOT NULL,
  kind         TEXT NOT NULL,          -- robot | human | info
  tier         INTEGER NOT NULL,
  price        INTEGER NOT NULL CHECK (price > 0),
  prior_success REAL NOT NULL,         -- success rate assumed before any history
  priors       TEXT NOT NULL DEFAULT '{}', -- provider-declared success rate per object type (JSON)
  actions      TEXT NOT NULL DEFAULT '[]', -- action ladder: [{id, name, price, prior, priors, needs_clear_path}]
  description  TEXT NOT NULL,
  token_hash   TEXT NOT NULL,
  active       INTEGER NOT NULL DEFAULT 1,
  reputation   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS verifiers (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  token_hash TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id          TEXT PRIMARY KEY,
  payer       TEXT NOT NULL REFERENCES payers(id),
  description TEXT NOT NULL,
  object_type TEXT NOT NULL,
  budget      INTEGER NOT NULL CHECK (budget > 0),
  committed   INTEGER NOT NULL DEFAULT 0,  -- locked + released, minus refunds
  status      TEXT NOT NULL,               -- open | done | abandoned
  scene       TEXT,                        -- camera scene analysis before the task (JSON)
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quotes (
  id          TEXT PRIMARY KEY,
  task_id     TEXT NOT NULL REFERENCES tasks(id),
  provider_id TEXT NOT NULL REFERENCES providers(id),
  action      TEXT NOT NULL DEFAULT 'default',
  price       INTEGER NOT NULL,
  nonce       TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  used        INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS jobs (
  id          TEXT PRIMARY KEY,
  task_id     TEXT NOT NULL REFERENCES tasks(id),
  provider_id TEXT NOT NULL REFERENCES providers(id),
  quote_id    TEXT NOT NULL REFERENCES quotes(id),
  action      TEXT NOT NULL DEFAULT 'default',
  price       INTEGER NOT NULL,
  state       TEXT NOT NULL,
  approved_by TEXT,
  needs_check INTEGER NOT NULL DEFAULT 0,
  report      TEXT,                     -- provider self-report (JSON), never a release basis
  evidence    TEXT,                     -- verifier evidence (JSON), the only release basis
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deadline_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memory (
  object_type TEXT NOT NULL,
  provider_id TEXT NOT NULL,              -- offer key: provider#action
  attempts    INTEGER NOT NULL DEFAULT 0,
  successes   INTEGER NOT NULL DEFAULT 0,
  last_reason TEXT,
  PRIMARY KEY (object_type, provider_id)
);

CREATE TABLE IF NOT EXISTS events (
  seq     INTEGER PRIMARY KEY AUTOINCREMENT,
  ts      TEXT NOT NULL,
  type    TEXT NOT NULL,
  task_id TEXT,
  job_id  TEXT,
  data    TEXT NOT NULL
);
`;

export function openDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON;");
  if (path !== ":memory:") db.exec("PRAGMA journal_mode = WAL;");
  db.exec(SCHEMA);
  return db;
}

/** Run fn inside one write transaction; roll back on any error. */
export function tx<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
