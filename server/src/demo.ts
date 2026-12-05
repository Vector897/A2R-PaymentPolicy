/**
 * Demo mode: lets the whole flow run on one computer without hardware.
 *
 * - "agent" endpoints sign quotes/approvals with the payer key, standing in for the OpenClaw plugin
 *   (the plugin does exactly the same signing; the model never sees the key in either case);
 * - a simulated robot arm claims its jobs and tries the task, with a success rate per object type;
 * - a simulated verifier reads the simulator's ground truth (not the arm's claim) and posts evidence.
 *
 * Real providers and verifiers keep working alongside: set DEMO_SIM_ARM=0 when a real arm is
 * connected, DEMO_SIM_VERIFIER=0 when the PineaCAM verifier is running.
 */
import type { Bazaar } from "./bazaar.ts";
import { approvalMessage, encodeAuthorization, paymentMessage, signMessage } from "./crypto.ts";
import type { Secrets } from "./config.ts";

export interface DemoOptions {
  simArm: boolean;
  simVerifier: boolean;
  /** Milliseconds the simulated arm takes per attempt. */
  armMillis: number;
  seed: number;
  /** Draw outcomes from the success rate instead of the deterministic rehearsal rule. */
  random: boolean;
}

/**
 * Simulator ground truth: chance the arm really gets the object into the box, per action and object.
 * Soft and round things defeat a simple grasp; a careful grasp (slow approach, soft grip, path around obstacles)
 * handles the crawfish toy but still not a soft ball or an egg.
 */
const ARM_SUCCESS: Record<string, Record<string, number>> = {
  "simple-grasp": { cube: 0.95, block: 0.95, cup: 0.7, crawfish: 0.45, "soft ball": 0.15, ball: 0.3, egg: 0.1 },
  "careful-grasp": { cube: 0.97, block: 0.97, cup: 0.85, crawfish: 0.75, "soft ball": 0.45, ball: 0.55, egg: 0.4 },
};

/** Small deterministic random generator so a rehearsed demo plays out the same way every time. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Demo {
  bz: Bazaar;
  secrets: Secrets;
  opts: DemoOptions;
  rand: () => number;
  /** Simulator ground truth: did the object end up in the target place for this job? */
  world = new Map<string, { placed: boolean; note: string }>();
  private busy = false;
  private timer?: NodeJS.Timeout;

  constructor(bz: Bazaar, secrets: Secrets, opts: DemoOptions) {
    this.bz = bz;
    this.secrets = secrets;
    this.opts = opts;
    this.rand = mulberry32(opts.seed);
  }

  start(): void {
    this.timer = setInterval(() => void this.tick(), 400);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  resetSeed(seed = this.opts.seed): void {
    this.rand = mulberry32(seed);
  }

  // ---------- agent stand-in (same signing as the OpenClaw plugin) ----------

  hire(taskId: string, providerId: string, approvedByHuman = false, actionId?: string) {
    const q = this.bz.quote(taskId, providerId, actionId);
    const payer = this.secrets.payer;
    const approvedBy = approvedByHuman ? "human" : undefined;
    const sig = signMessage(payer.privateKeyPem, paymentMessage({ quoteId: q.quote_id, nonce: q.nonce, amount: q.price, payer: payer.id, approvedBy }));
    const header = encodeAuthorization({ quote_id: q.quote_id, nonce: q.nonce, amount: q.price, payer: payer.id, approved_by: approvedBy, sig });
    return { quote: q, ...this.bz.pay(providerId, header) };
  }

  approve(jobId: string) {
    const payer = this.secrets.payer;
    return this.bz.approve(jobId, { payerSig: signMessage(payer.privateKeyPem, approvalMessage(jobId, payer.id)) });
  }

  /** Stand-in for the PineaCAM perception step: describe what the camera sees before the task starts. */
  simulateScene(taskId: string, obstacle: boolean) {
    const task = this.bz.task(taskId);
    return this.bz.setScene(this.secrets.verifiers["verifier:sim"], taskId, {
      object_type: task.object_type,
      objects: [task.object_type, "box"].concat(obstacle ? ["cup"] : []),
      obstacles: obstacle ? ["cup between the object and the box"] : [],
      path_clear: !obstacle,
      notes: obstacle
        ? "a cup stands on the straight path; plan a path around it"
        : `path is clear; the ${task.object_type} is ${["soft ball", "egg", "ball"].includes(task.object_type) ? "soft or round, so a simple grasp may slip" : "easy to grip"}`,
    });
  }

  /** A person finished the job (e.g. by teleoperating the arm with the leader arm). Updates the simulator world. */
  humanDone(jobId: string, placed: boolean, note: string) {
    const token = this.secrets.providers["provider:human-expert"];
    this.world.set(jobId, { placed, note });
    return this.bz.report(token, jobId, { status: placed ? "done" : "failed", note });
  }

  humanClaim() {
    return this.bz.claimNext(this.secrets.providers["provider:human-expert"]);
  }

  // ---------- simulated arm + simulated verifier ----------

  private async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      if (this.opts.simArm) await this.armStep();
      if (this.opts.simVerifier) this.verifierStep();
    } catch (err) {
      console.error("demo tick:", (err as Error).message);
    } finally {
      this.busy = false;
    }
  }

  private async armStep(): Promise<void> {
    const token = this.secrets.providers["provider:arm-cheap"];
    const claim = this.bz.claimNext(token);
    if (!claim) return;
    const objectType = claim.context.task.object_type;
    const action = claim.job.action;
    await new Promise((r) => setTimeout(r, this.opts.armMillis));
    const p = (ARM_SUCCESS[action] ?? ARM_SUCCESS["simple-grasp"])[objectType] ?? 0.5;
    // Rehearsed demos need the same story every time: by default the arm succeeds exactly when its
    // success rate for this object is at least 50%. DEMO_RANDOM=1 draws from the rate instead.
    const placed = this.opts.random ? this.rand() < p : p >= 0.5;
    const how = action === "careful-grasp" ? "careful grasp" : "simple grasp";
    const note = placed
      ? `${how}: gripper closed on the ${objectType}, moved it to the box`
      : `${how}: the ${objectType} slipped out of the gripper during the lift`;
    this.world.set(claim.job.id, { placed, note });
    // A cheap arm only knows its motion finished, so it always claims "done". The verifier decides.
    this.bz.report(token, claim.job.id, { status: "done", note: `${how} motion sequence finished` });
  }

  private verifierStep(): void {
    const token = this.secrets.verifiers["verifier:sim"];
    for (const job of this.bz.awaitingEvidence(token)) {
      if (job.state !== "VERIFYING") continue;
      const truth = this.world.get(job.job_id);
      if (!truth) continue; // a real provider's job: leave it to a real verifier
      this.bz.submitEvidence(token, job.job_id, {
        done: truth.placed,
        confidence: 0.93,
        reason: truth.placed ? `the ${job.object_type} is inside the box` : `the ${job.object_type} is still outside the box`,
        image_ref: truth.placed ? "/sim/pineacam_done.jpg" : "/sim/pineacam_refund.jpg",
      });
    }
  }
}
