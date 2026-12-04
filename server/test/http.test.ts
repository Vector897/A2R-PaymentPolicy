import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { openDb } from "../src/db.ts";
import { Bazaar } from "../src/bazaar.ts";
import { createApp } from "../src/app.ts";
import { approvalMessage, encodeAuthorization, generatePayerKeys, paymentMessage, signMessage } from "../src/crypto.ts";

test("HTTP: 402 quote, pay, approval, claim with context, evidence, ledger verify", async () => {
  const bz = new Bazaar(openDb(":memory:"));
  const keys = generatePayerKeys();
  bz.registerPayer("agent:owner", keys.publicKeyPem, 30);
  const arm = bz.registerProvider({ id: "provider:arm-cheap", name: "arm", kind: "robot", tier: 1, price: 1, priorSuccess: 0.85, description: "" });
  const human = bz.registerProvider({ id: "provider:human-expert", name: "human", kind: "human", tier: 4, price: 4, priorSuccess: 0.95, description: "" });
  const cam = bz.registerVerifier("verifier:pineacam", "cam");
  const server = createApp({ bazaar: bz, operatorToken: "op-secret" });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    fetch(base + path, { method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined });

  try {
    // Task creation needs the operator token
    assert.equal((await call("POST", "/tasks", { payer: "agent:owner", description: "x", object_type: "ball", budget: 6 })).status, 401);
    const task = await (await call("POST", "/tasks", { payer: "agent:owner", description: "soft ball into the box", object_type: "soft ball", budget: 6 }, { authorization: "Bearer op-secret" })).json();

    async function hire(providerId: string) {
      const r402 = await call("POST", `/providers/${providerId}/jobs`, { task_id: task.id });
      assert.equal(r402.status, 402);
      const q = await r402.json();
      const sig = signMessage(keys.privateKeyPem, paymentMessage({ quoteId: q.quote_id, nonce: q.nonce, amount: q.price, payer: "agent:owner" }));
      const header = encodeAuthorization({ quote_id: q.quote_id, nonce: q.nonce, amount: q.price, payer: "agent:owner", sig });
      return call("POST", `/providers/${providerId}/jobs`, { task_id: task.id }, { "x-payment": header });
    }

    // Cheap arm: locked immediately, then fails verification
    const r1 = await hire("provider:arm-cheap");
    assert.equal(r1.status, 201);
    const job1 = (await r1.json()).job;
    assert.equal((await call("GET", "/jobs/next", undefined, { authorization: `Bearer ${arm}` })).status, 200);
    await call("POST", `/jobs/${job1.id}/report`, { status: "done", note: "gripper closed" }, { authorization: `Bearer ${arm}` });
    const waiting = await (await call("GET", "/jobs/awaiting-evidence", undefined, { authorization: `Bearer ${cam}` })).json();
    assert.deepEqual(waiting.jobs.map((j: any) => j.job_id), [job1.id]);
    assert.equal(waiting.jobs[0].description, "soft ball into the box");
    assert.equal((await call("GET", "/jobs/awaiting-evidence")).status, 401);
    const ev1 = await call("POST", `/jobs/${job1.id}/evidence`, { done: false, confidence: 0.9, reason: "ball is still on the table" }, { authorization: `Bearer ${cam}` });
    assert.equal((await ev1.json()).state, "REFUNDED");

    // Human: above the auto limit, so 202 and wait for approval
    const r2 = await hire("provider:human-expert");
    assert.equal(r2.status, 202);
    const job2 = (await r2.json()).job;
    const approved = await call("POST", `/jobs/${job2.id}/approve`, { payer_sig: signMessage(keys.privateKeyPem, approvalMessage(job2.id, "agent:owner")) });
    assert.equal((await approved.json()).state, "LOCKED");

    const claim = await (await call("GET", "/jobs/next", undefined, { authorization: `Bearer ${human}` })).json();
    assert.equal(claim.job.id, job2.id);
    assert.equal(claim.context.attempts[0].evidence.reason, "ball is still on the table");

    const ev2 = await call("POST", `/jobs/${job2.id}/evidence`, { done: true, confidence: 0.95, reason: "ball is in the box" }, { authorization: `Bearer ${cam}` });
    assert.equal((await ev2.json()).state, "RELEASED");

    const verify = await (await call("GET", "/ledger/verify")).json();
    assert.equal(verify.ok, true);
    const accounts = (await (await call("GET", "/accounts")).json()).accounts as { id: string; balance: number }[];
    const bal = Object.fromEntries(accounts.map((a) => [a.id, a.balance]));
    assert.equal(bal["agent:owner"], 26);
    assert.equal(bal["provider:human-expert"], 4);
    assert.equal(bal["provider:arm-cheap"], 0);

    // Wrong provider token cannot report on someone else's job
    assert.equal((await call("POST", `/jobs/${job2.id}/report`, { status: "done" }, { authorization: "Bearer nope" })).status, 401);
  } finally {
    server.close();
  }
});
