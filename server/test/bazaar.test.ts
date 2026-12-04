import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../src/db.ts";
import { Bazaar, DEFAULT_CONFIG, type BazaarConfig } from "../src/bazaar.ts";
import { balanceOf, ESCROW, verifyLedger } from "../src/ledger.ts";
import { approvalMessage, encodeAuthorization, generatePayerKeys, paymentMessage, signMessage } from "../src/crypto.ts";

const PAYER = "agent:test";

function setup(cfg: Partial<BazaarConfig> = {}) {
  let clock = new Date("2026-12-04T08:00:00Z");
  const db = openDb(":memory:");
  const bz = new Bazaar(db, { ...DEFAULT_CONFIG, ...cfg }, () => clock);
  const keys = generatePayerKeys();
  bz.registerPayer(PAYER, keys.publicKeyPem, 20);
  const armToken = bz.registerProvider({ id: "provider:arm", name: "Cheap arm", kind: "robot", tier: 1, price: 1, priorSuccess: 0.9, description: "pick and place" });
  const humanToken = bz.registerProvider({ id: "provider:human", name: "Human expert", kind: "human", tier: 4, price: 4, priorSuccess: 0.95, description: "on-site human" });
  const verifierToken = bz.registerVerifier("verifier:cam", "PineaCAM");

  function pay(taskId: string, providerId: string, opts: { approvedBy?: string; tamperAmount?: number; reuse?: any } = {}) {
    const q = opts.reuse ?? bz.quote(taskId, providerId);
    const amount = opts.tamperAmount ?? q.price;
    const sig = signMessage(keys.privateKeyPem, paymentMessage({ quoteId: q.quote_id, nonce: q.nonce, amount: q.price, payer: PAYER, approvedBy: opts.approvedBy }));
    const header = encodeAuthorization({ quote_id: q.quote_id, nonce: q.nonce, amount, payer: PAYER, approved_by: opts.approvedBy, sig });
    return { q, result: bz.pay(providerId, header) };
  }
  return {
    bz, db, keys, armToken, humanToken, verifierToken, pay,
    advance: (s: number) => { clock = new Date(clock.getTime() + s * 1000); },
  };
}

test("cheap robot succeeds: escrow locks then releases on evidence", () => {
  const { bz, pay, armToken, verifierToken } = setup();
  const task = bz.createTask({ payer: PAYER, description: "put the cube in the box", objectType: "cube", budget: 6 });
  const { result } = pay(task.id, "provider:arm");
  assert.equal(result.job.state, "LOCKED");
  assert.equal(balanceOf(bz.db, PAYER), 19);
  assert.equal(balanceOf(bz.db, ESCROW), 1);

  const claimed = bz.claimNext(armToken)!;
  assert.equal(claimed.job.id, result.job.id);
  bz.report(armToken, result.job.id, { status: "done" });
  assert.equal(bz.job(result.job.id).state, "VERIFYING");

  bz.submitEvidence(verifierToken, result.job.id, { done: true, confidence: 0.92, reason: "cube is inside the box", image_ref: "img1" });
  assert.equal(bz.job(result.job.id).state, "RELEASED");
  assert.equal(balanceOf(bz.db, "provider:arm"), 1);
  assert.equal(balanceOf(bz.db, ESCROW), 0);
  assert.equal(bz.task(task.id).status, "done");
  assert.ok(verifyLedger(bz.db).ok);
});

test("robot says done but evidence says no: refund and reputation drops", () => {
  const { bz, pay, armToken, verifierToken } = setup();
  const task = bz.createTask({ payer: PAYER, description: "put the soft ball in the box", objectType: "soft ball", budget: 6 });
  const { result } = pay(task.id, "provider:arm");
  bz.claimNext(armToken);
  bz.report(armToken, result.job.id, { status: "done" });
  bz.submitEvidence(verifierToken, result.job.id, { done: false, confidence: 0.9, reason: "ball is on the table, not in the box" });
  assert.equal(bz.job(result.job.id).state, "REFUNDED");
  assert.equal(balanceOf(bz.db, PAYER), 20);
  assert.equal(bz.task(task.id).committed, 0);
  assert.equal(bz.provider("provider:arm").reputation, -2);
});

test("above auto-approve limit: waits for human, then locks on signed approval", () => {
  const { bz, pay, keys } = setup();
  const task = bz.createTask({ payer: PAYER, description: "ball", objectType: "soft ball", budget: 6 });
  const { result } = pay(task.id, "provider:human");
  assert.equal(result.policy.decision, "needs_approval");
  assert.equal(result.job.state, "PENDING_APPROVAL");
  assert.equal(balanceOf(bz.db, PAYER), 20, "nothing locked before approval");

  assert.throws(() => bz.approve(result.job.id, { payerSig: "not-a-signature" }), /does not verify/);
  const sig = signMessage(keys.privateKeyPem, approvalMessage(result.job.id, PAYER));
  assert.equal(bz.approve(result.job.id, { payerSig: sig }).state, "LOCKED");
  assert.equal(balanceOf(bz.db, PAYER), 16);
});

test("authorization carrying human approval locks immediately", () => {
  const { bz, pay } = setup();
  const task = bz.createTask({ payer: PAYER, description: "ball", objectType: "soft ball", budget: 6 });
  const { result } = pay(task.id, "provider:human", { approvedBy: "human" });
  assert.equal(result.job.state, "LOCKED");
});

test("over task budget is denied in code", () => {
  const { bz, pay } = setup();
  const task = bz.createTask({ payer: PAYER, description: "ball", objectType: "soft ball", budget: 3 });
  assert.throws(() => pay(task.id, "provider:human", { approvedBy: "human" }), /exceeds remaining task budget/);
  assert.equal(balanceOf(bz.db, PAYER), 20);
});

test("blocked provider is denied even if it is cheap", () => {
  const { bz, pay } = setup({ policy: { ...DEFAULT_CONFIG.policy, blocklist: ["provider:arm"] } });
  const task = bz.createTask({ payer: PAYER, description: "cube", objectType: "cube", budget: 6 });
  assert.throws(() => pay(task.id, "provider:arm"), /blocked/);
});

test("replay, wrong amount and forged signature are rejected", () => {
  const { bz, pay, keys } = setup();
  const task = bz.createTask({ payer: PAYER, description: "cube", objectType: "cube", budget: 6 });
  const { q } = pay(task.id, "provider:arm");
  assert.throws(() => pay(task.id, "provider:arm", { reuse: q }), /replay rejected/);

  const q2 = bz.quote(task.id, "provider:arm");
  assert.throws(() => pay(task.id, "provider:arm", { reuse: q2, tamperAmount: 0 }), /authorized 0/);

  const other = generatePayerKeys();
  const forged = signMessage(other.privateKeyPem, paymentMessage({ quoteId: q2.quote_id, nonce: q2.nonce, amount: q2.price, payer: PAYER }));
  const header = encodeAuthorization({ quote_id: q2.quote_id, nonce: q2.nonce, amount: q2.price, payer: PAYER, sig: forged });
  assert.throws(() => bz.pay("provider:arm", header), /signature does not verify/);
  void keys;
});

test("expired quote is rejected", () => {
  const { bz, pay, advance } = setup();
  const task = bz.createTask({ payer: PAYER, description: "cube", objectType: "cube", budget: 6 });
  const q = bz.quote(task.id, "provider:arm");
  advance(DEFAULT_CONFIG.quoteTtlSeconds + 1);
  assert.throws(() => pay(task.id, "provider:arm", { reuse: q }), /expired/);
});

test("provider reporting failure refunds at once", () => {
  const { bz, pay, armToken } = setup();
  const task = bz.createTask({ payer: PAYER, description: "ball", objectType: "soft ball", budget: 6 });
  const { result } = pay(task.id, "provider:arm");
  bz.claimNext(armToken);
  bz.report(armToken, result.job.id, { status: "failed", note: "ball slipped out of the gripper twice" });
  assert.equal(bz.job(result.job.id).state, "REFUNDED");
  assert.equal(balanceOf(bz.db, PAYER), 20);
});

test("low-confidence evidence waits for a human check", () => {
  const { bz, pay, armToken, verifierToken } = setup();
  const task = bz.createTask({ payer: PAYER, description: "cube", objectType: "cube", budget: 6 });
  const { result } = pay(task.id, "provider:arm");
  bz.claimNext(armToken);
  bz.submitEvidence(verifierToken, result.job.id, { done: true, confidence: 0.4, reason: "image is blurry" });
  const j = bz.job(result.job.id);
  assert.equal(j.state, "VERIFYING");
  assert.equal(j.needs_check, 1);
  assert.equal(balanceOf(bz.db, ESCROW), 1, "funds stay in escrow");
  bz.resolve(result.job.id, "release", "operator looked at the photo");
  assert.equal(bz.job(result.job.id).state, "RELEASED");
});

test("timeout refunds a running job; unanswered approval is cancelled", () => {
  const { bz, pay, armToken, advance } = setup();
  const task = bz.createTask({ payer: PAYER, description: "cube", objectType: "cube", budget: 10 });
  const { result: a } = pay(task.id, "provider:arm");
  bz.claimNext(armToken);
  const { result: b } = pay(task.id, "provider:human");
  advance(DEFAULT_CONFIG.approvalTimeoutSeconds + 1);
  assert.equal(bz.sweep(), 2);
  assert.equal(bz.job(a.job.id).state, "REFUNDED");
  assert.equal(bz.job(b.job.id).state, "CANCELLED");
  assert.equal(balanceOf(bz.db, PAYER), 20);
});

test("illegal state change is rejected", () => {
  const { bz, pay, armToken, verifierToken } = setup();
  const task = bz.createTask({ payer: PAYER, description: "cube", objectType: "cube", budget: 6 });
  const { result } = pay(task.id, "provider:arm");
  bz.claimNext(armToken);
  bz.submitEvidence(verifierToken, result.job.id, { done: true, confidence: 0.9, reason: "ok" });
  assert.throws(() => bz.submitEvidence(verifierToken, result.job.id, { done: false, confidence: 0.9, reason: "again" }), /not_verifiable|is RELEASED/);
  assert.throws(() => bz.reject(result.job.id), /cannot go from RELEASED/);
});

test("tampering with a past ledger row is detected", () => {
  const { bz, pay } = setup();
  const task = bz.createTask({ payer: PAYER, description: "cube", objectType: "cube", budget: 6 });
  pay(task.id, "provider:arm");
  assert.ok(verifyLedger(bz.db).ok);
  bz.db.prepare("UPDATE ledger SET amount = 99 WHERE seq = 1").run();
  const v = verifyLedger(bz.db);
  assert.equal(v.ok, false);
  assert.ok(v.problems.some((p) => p.includes("edited")));
});

test("failure memory: after repeated robot failures on soft balls, the human is recommended first", () => {
  const { bz, pay, armToken, verifierToken } = setup();
  const before = bz.recommend(bz.createTask({ payer: PAYER, description: "ball", objectType: "soft ball", budget: 12 }).id);
  assert.equal(before.ranked[0].provider_id, "provider:arm", "with no history the cheap arm looks best");

  for (let i = 0; i < 3; i++) {
    const t = bz.createTask({ payer: PAYER, description: `ball ${i}`, objectType: "soft ball", budget: 6 });
    const { result } = pay(t.id, "provider:arm");
    bz.claimNext(armToken);
    bz.submitEvidence(verifierToken, result.job.id, { done: false, confidence: 0.9, reason: "ball slipped" });
  }
  const after = bz.recommend(bz.createTask({ payer: PAYER, description: "ball again", objectType: "soft ball", budget: 12 }).id);
  assert.equal(after.ranked[0].provider_id, "provider:human");
  const arm = after.ranked.find((r) => r.provider_id === "provider:arm")!;
  assert.ok(arm.skip?.includes("0/3"), `arm should be skipped by history, got ${arm.skip}`);
});

test("human picking up a task sees the failed robot attempt and its evidence", () => {
  const { bz, pay, armToken, humanToken, verifierToken } = setup();
  const task = bz.createTask({ payer: PAYER, description: "ball", objectType: "soft ball", budget: 6 });
  const { result } = pay(task.id, "provider:arm");
  bz.claimNext(armToken);
  bz.report(armToken, result.job.id, { status: "done", note: "grip closed" });
  bz.submitEvidence(verifierToken, result.job.id, { done: false, confidence: 0.9, reason: "ball rolled off", image_ref: "fail.jpg" });
  pay(task.id, "provider:human", { approvedBy: "human" });
  const claim = bz.claimNext(humanToken)!;
  const prior = claim.context.attempts.find((a) => a.provider_id === "provider:arm")!;
  assert.equal(prior.state, "REFUNDED");
  assert.equal(prior.evidence.image_ref, "fail.jpg");
  assert.equal(prior.report.note, "grip closed");
});

test("declared per-object prior: one verified failure on a soft ball sends the next attempt to the human", () => {
  const db = openDb(":memory:");
  const bz = new Bazaar(db, { ...DEFAULT_CONFIG, policy: { ...DEFAULT_CONFIG.policy, blocklist: ["provider:shady"] } });
  const keys = generatePayerKeys();
  bz.registerPayer(PAYER, keys.publicKeyPem, 20);
  const arm = bz.registerProvider({ id: "provider:arm", name: "arm", kind: "robot", tier: 1, price: 1, priorSuccess: 0.85, description: "", priors: { "soft ball": 0.3 } });
  bz.registerProvider({ id: "provider:human", name: "human", kind: "human", tier: 4, price: 4, priorSuccess: 0.95, description: "" });
  bz.registerProvider({ id: "provider:shady", name: "shady", kind: "robot", tier: 1, price: 1, priorSuccess: 0.99, description: "" });
  const cam = bz.registerVerifier("verifier:cam", "cam");

  const task = bz.createTask({ payer: PAYER, description: "ball", objectType: "soft ball", budget: 6 });
  const first = bz.recommend(task.id);
  assert.equal(first.ranked[0].provider_id, "provider:arm", "cheap arm is worth one try: 1 + 0.7 x 4 = 3.8 < 4");
  assert.equal(first.ranked[0].expected_cost, 3.8, "fallback must be the human, not the blocked provider");

  const q = bz.quote(task.id, "provider:arm");
  const sig = signMessage(keys.privateKeyPem, paymentMessage({ quoteId: q.quote_id, nonce: q.nonce, amount: q.price, payer: PAYER }));
  const job = bz.pay("provider:arm", encodeAuthorization({ quote_id: q.quote_id, nonce: q.nonce, amount: q.price, payer: PAYER, sig })).job;
  bz.claimNext(arm);
  bz.submitEvidence(cam, job.id, { done: false, confidence: 0.9, reason: "ball slipped" });

  const second = bz.recommend(task.id);
  assert.equal(second.ranked[0].provider_id, "provider:human");
});

test("action ladder: simple grasp, then careful grasp, then the human; camera obstacle skips the straight path", () => {
  const bz = new Bazaar(openDb(":memory:"));
  const keys = generatePayerKeys();
  bz.registerPayer(PAYER, keys.publicKeyPem, 20);
  const arm = bz.registerProvider({
    id: "provider:arm", name: "arm", kind: "robot", tier: 1, price: 1, priorSuccess: 0.85, description: "",
    actions: [
      { id: "simple-grasp", name: "simple", price: 1, prior: 0.85, priors: { "soft ball": 0.4 }, needs_clear_path: true },
      { id: "careful-grasp", name: "careful", price: 2, prior: 0.9, priors: { "soft ball": 0.6 } },
    ],
  });
  bz.registerProvider({ id: "provider:human", name: "human", kind: "human", tier: 4, price: 4, priorSuccess: 0.95, description: "",
    actions: [{ id: "teleop", name: "teleop", price: 4, prior: 0.95 }] });
  const cam = bz.registerVerifier("verifier:cam", "cam");
  const hire = (taskId: string, providerId: string, action: string, approvedBy?: string) => {
    const q = bz.quote(taskId, providerId, action);
    assert.equal(q.price, action === "careful-grasp" ? 2 : action === "teleop" ? 4 : 1);
    const sig = signMessage(keys.privateKeyPem, paymentMessage({ quoteId: q.quote_id, nonce: q.nonce, amount: q.price, payer: PAYER, approvedBy }));
    return bz.pay(providerId, encodeAuthorization({ quote_id: q.quote_id, nonce: q.nonce, amount: q.price, payer: PAYER, approved_by: approvedBy, sig })).job;
  };
  const fail = (jobId: string) => { bz.claimNext(arm); bz.submitEvidence(cam, jobId, { done: false, confidence: 0.9, reason: "slipped" }); };
  const top = (taskId: string) => { const r = bz.recommend(taskId).ranked[0]; return `${r.provider_id}#${r.action}`; };

  const t = bz.createTask({ payer: PAYER, description: "ball", objectType: "soft ball", budget: 10 });
  assert.equal(top(t.id), "provider:arm#simple-grasp");      // 1 + 0.6*4 = 3.4
  const j1 = hire(t.id, "provider:arm", "simple-grasp");
  assert.equal(j1.action, "simple-grasp");
  fail(j1.id);
  assert.equal(top(t.id), "provider:arm#careful-grasp");     // 2 + 0.4*4 = 3.6 < 4
  fail(hire(t.id, "provider:arm", "careful-grasp").id);
  assert.equal(top(t.id), "provider:human#teleop");

  // Memory: the next soft ball goes straight to the human
  const t2 = bz.createTask({ payer: PAYER, description: "ball 2", objectType: "soft ball", budget: 10 });
  assert.equal(top(t2.id), "provider:human#teleop");

  // Scene: an obstacle on the straight path removes the simple grasp before anything is tried
  const t3 = bz.createTask({ payer: PAYER, description: "cube", objectType: "cube", budget: 10 });
  assert.equal(top(t3.id), "provider:arm#simple-grasp");
  bz.setScene(cam, t3.id, { obstacles: ["cup"], path_clear: false });
  const r3 = bz.recommend(t3.id);
  assert.equal(`${r3.ranked[0].provider_id}#${r3.ranked[0].action}`, "provider:arm#careful-grasp");
  assert.match(r3.ranked.find((r) => r.action === "simple-grasp")!.skip!, /obstacle/);
});
