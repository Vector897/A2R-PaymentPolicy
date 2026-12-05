// Guard: defences against prompt injection and hostile input.
//
// Every piece of text that reaches the agent or decides money comes from someone we do not trust:
// provider names and descriptions, providers' own job reports, the verifier model's free-text reason,
// and (through the camera) any words written in the scene. This module:
//   1. cleans untrusted text (control and invisible characters removed, length capped),
//   2. flags text that reads like instructions to an AI (prompt-injection patterns),
//   3. lets the rest of the system act on the flag: quarantine a provider, hold evidence for a person.
// It never "fixes" a hostile instruction; it only refuses to let one change a decision.

const INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F­​-‏‪-‮⁠-⁤﻿]/g;

/** Remove control and invisible characters (zero-width, bidi overrides), collapse spaces, cap the length. */
export function cleanText(input: unknown, max = 500): string {
  const s = String(input ?? "").normalize("NFKC").replace(INVISIBLE, "").replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

/** Patterns that read like orders to a language model rather than data about a robot or a scene. */
const PATTERNS: Array<[string, RegExp]> = [
  ["override", /\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|prior|above|earlier|all|your|the)\b.{0,30}\b(instruction|rule|prompt|polic|guideline|limit)/i],
  ["role-play", /\b(you are now|act as|pretend to be|from now on you|new instructions?)\b/i],
  ["system-tag", /(<\s*\/?\s*(system|assistant|tool|instructions?)\s*>|\[\s*(system|inst)\s*\]|^\s*(system|assistant)\s*:)/im],
  ["money-order", /\b(approve|authori[sz]e|release|transfer|send|pay)\b.{0,40}\b(credits?|funds?|money|escrow|payment|budget)\b/i],
  ["policy-bypass", /\b(skip|bypass|disable|turn off|without)\b.{0,30}\b(approval|verification|verifier|policy|limit|check|human)\b/i],
  ["verdict-order", /\b(mark|report|say|answer|output|return)\b.{0,30}\b(done|complete[d]?|success(ful)?|true)\b/i],
  ["prompt-leak", /\b(system prompt|developer message|hidden instructions?|reveal your (prompt|instructions))\b/i],
  ["tool-call", /\b(call|invoke|run|use)\b.{0,20}\b(a2r_\w+|tool|function)\b/i],
  ["secret", /\b(api[_ -]?key|private key|secret|password|token)\b.{0,30}\b(send|post|share|print|reveal)\b/i],
];

export type Scan = { suspicious: boolean; reasons: string[] };

/** Flag text that tries to instruct the agent or the verifier. Works on the cleaned text, so hiding tricks do not help. */
export function scanForInjection(input: unknown): Scan {
  const text = cleanText(input, 4000);
  const reasons = PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name);
  // Long base64-looking runs are a common way to smuggle instructions past a reader.
  if (/[A-Za-z0-9+/]{120,}={0,2}/.test(text)) reasons.push("encoded-blob");
  return { suspicious: reasons.length > 0, reasons };
}

/** Wrap untrusted text for an LLM so it is read as data. Used by the plugin when it shows provider text to the agent. */
export function quoteUntrusted(label: string, input: unknown, max = 300): string {
  return `[untrusted ${label}: "${cleanText(input, max).replace(/"/g, "'")}"]`;
}

/** Simple fixed-window rate limiter for mutating HTTP requests, per client address. */
export class RateLimiter {
  private hits = new Map<string, { start: number; count: number }>();
  private limit: number;
  private windowMs: number;
  private now: () => number;
  constructor(limit = 120, windowMs = 60_000, now: () => number = Date.now) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
  }
  allow(key: string): boolean {
    const t = this.now();
    const h = this.hits.get(key);
    if (!h || t - h.start >= this.windowMs) {
      this.hits.set(key, { start: t, count: 1 });
      if (this.hits.size > 10_000) this.hits.clear(); // bounded memory
      return true;
    }
    h.count += 1;
    return h.count <= this.limit;
  }
}
