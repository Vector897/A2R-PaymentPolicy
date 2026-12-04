/**
 * Spending policy. Runs in code, never in the model: the agent cannot raise
 * limits, approve itself, or talk its way past these checks.
 */
export interface PolicyConfig {
  /** Hires at or below this price go through without asking the human. */
  autoApproveLimit: number;
  /** Total the payer may commit per UTC day across all tasks. */
  dailyCap: number;
  /** When set, only these providers can be hired. */
  allowlist?: string[];
  /** Providers that are never hired (e.g. caught trying prompt injection). */
  blocklist?: string[];
}

export interface PolicyInput {
  providerId: string;
  price: number;
  taskBudget: number;
  taskCommitted: number;
  todayCommitted: number;
  approvedByHuman: boolean;
}

export type PolicyDecision =
  | { decision: "allow"; reasons: string[] }
  | { decision: "needs_approval"; reasons: string[] }
  | { decision: "deny"; reasons: string[] };

export function evaluatePolicy(cfg: PolicyConfig, p: PolicyInput): PolicyDecision {
  const deny: string[] = [];
  if (cfg.blocklist?.includes(p.providerId)) deny.push(`provider ${p.providerId} is blocked`);
  if (cfg.allowlist && !cfg.allowlist.includes(p.providerId)) deny.push(`provider ${p.providerId} is not on the allowlist`);
  if (p.taskCommitted + p.price > p.taskBudget) {
    deny.push(`price ${p.price} exceeds remaining task budget ${p.taskBudget - p.taskCommitted}`);
  }
  if (p.todayCommitted + p.price > cfg.dailyCap) {
    deny.push(`price ${p.price} exceeds remaining daily cap ${cfg.dailyCap - p.todayCommitted}`);
  }
  if (deny.length) return { decision: "deny", reasons: deny };

  if (p.price > cfg.autoApproveLimit && !p.approvedByHuman) {
    return {
      decision: "needs_approval",
      reasons: [`price ${p.price} is above the auto-approve limit ${cfg.autoApproveLimit}`],
    };
  }
  return { decision: "allow", reasons: [] };
}
