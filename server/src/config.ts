import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { DEFAULT_CONFIG, type BazaarConfig } from "./bazaar.ts";

/**
 * Where the service keeps its database, keys, tokens and evidence images.
 * Outside the code folder on purpose: secrets can never be committed by accident,
 * and SQLite is not reliable on a Windows folder mounted into WSL.
 */
export const DATA_DIR = resolve(process.env.ROBOBAZAAR_DATA ?? join(homedir(), ".robobazaar"));
export const DB_PATH = join(DATA_DIR, "bazaar.db");
export const SECRETS_PATH = join(DATA_DIR, "secrets.json");
export const EVIDENCE_DIR = join(DATA_DIR, "evidence");

export interface Secrets {
  operatorToken: string;
  payer: { id: string; publicKeyPem: string; privateKeyPem: string };
  providers: Record<string, string>; // provider id -> bearer token
  verifiers: Record<string, string>; // verifier id -> bearer token
}

export function loadSecrets(): Secrets {
  if (!existsSync(SECRETS_PATH)) {
    throw new Error(`no ${SECRETS_PATH}; run "npm run init" first`);
  }
  return JSON.parse(readFileSync(SECRETS_PATH, "utf8"));
}

export function loadConfig(): BazaarConfig {
  const n = (name: string, fallback: number) => (process.env[name] ? Number(process.env[name]) : fallback);
  return {
    ...DEFAULT_CONFIG,
    policy: {
      ...DEFAULT_CONFIG.policy,
      autoApproveLimit: n("ROBOBAZAAR_AUTO_APPROVE_LIMIT", DEFAULT_CONFIG.policy.autoApproveLimit),
      dailyCap: n("ROBOBAZAAR_DAILY_CAP", DEFAULT_CONFIG.policy.dailyCap),
      blocklist: (process.env.ROBOBAZAAR_BLOCKLIST ?? "provider:shady-arm").split(",").map((s) => s.trim()).filter(Boolean),
    },
    jobTimeoutSeconds: n("ROBOBAZAAR_JOB_TIMEOUT", DEFAULT_CONFIG.jobTimeoutSeconds),
  };
}
