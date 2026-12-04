# RoboBazaar

Let your OpenClaw hire robots for physical tasks. The agent sends the cheapest capable robot first; if the robot fails, the job goes to a human together with the full record of what the robot tried. Credits stay in escrow until an independent verifier (a camera plus a vision model) provides evidence that the job is done. Every failure is remembered, so the next hire is routed better and costs less.

Built for Claw Hack Shenzhen (December 4–5, 2026).

> Settlement uses demo credits and a tamper-evident ledger. No real money or cryptocurrency is involved.

## Status

| Part | State |
|---|---|
| `server/` escrow, ledger, policy, failure memory, HTTP API, demo mode | working, 17 tests passing |
| `dashboard/` workflow, price list, approvals, human takeover desk, ledger | working (tested end to end in the browser) |
| `verifier/pineacam_verifier.py` PineaCAM + MiniCPM-V | written, parser tests passing; not yet run on the board |
| `providers/rebot_adapter.py` Seeed reBot Arm B601 | written; not yet run against a real arm |
| `plugin/` OpenClaw plugin | in progress |

## How it works

1. The agent creates a task with a budget and asks for recommendations. Providers are ranked by expected cost: `price + (1 - success rate) × fallback price`, where the success rate comes from past attempts on the same kind of object.
2. Hiring is an HTTP 402 two-step: the first request returns a quote; the second carries a payment authorization signed with the payer's Ed25519 key.
3. Policy runs in code: task budget, daily cap, blocklist, and an auto-approve limit. Anything above the limit waits for a human.
4. Credits move from the payer to escrow. The provider claims the job and receives the history of earlier attempts on the task.
5. A provider's own "done" report is never enough. Only verifier evidence releases or refunds the escrow; low-confidence evidence waits for a human check. Timeouts refund automatically.
6. Every transfer is appended to a hash-chained ledger; `/ledger/verify` recomputes all hashes and balances.

## Run the server

Requires Node.js 24 or newer (it runs the TypeScript sources directly). No dependencies to install.

```bash
cd server
node src/init.ts --reset   # demo payer, providers and verifiers; writes ~/.robobazaar/secrets.json
node src/main.ts           # http://127.0.0.1:8787
node --test "test/**/*.test.ts"
```

Open http://127.0.0.1:8787 for the dashboard. Demo mode (on by default) adds a simulated arm, a simulated verifier
that reads the simulator's ground truth, and a human takeover desk, so the whole flow runs on one computer:

1. Publish a task (e.g. a soft ball, budget 6) and press "let the agent run".
2. The cheap arm is tried first (expected cost 3.8 < 4), claims "done", the verifier says the ball is still outside the box: refund.
3. The agent escalates to the human operator (4 credits, above the auto-approve limit): approve it.
4. On the takeover desk the operator sees the arm's failed attempt and photo, teleoperates the arm with the leader arm, and reports done. Verified: release.
5. Run the same object again: failure memory sends it straight to the human.

Demo settings: `DEMO=0` turns demo mode off; `DEMO_SIM_ARM=0` when a real arm adapter is connected; `DEMO_SIM_VERIFIER=0` when the
PineaCAM verifier runs; `DEMO_RANDOM=1` draws arm outcomes from the success rate instead of the fixed rehearsal rule.

Settings (environment variables): `PORT`, `HOST`, `ROBOBAZAAR_DATA`, `ROBOBAZAAR_AUTO_APPROVE_LIMIT`, `ROBOBAZAAR_DAILY_CAP`, `ROBOBAZAAR_BLOCKLIST`, `ROBOBAZAAR_JOB_TIMEOUT`.

## API

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/health` | anyone | liveness |
| GET | `/providers` | anyone | list providers |
| POST | `/tasks` | operator | create a task (`payer`, `description`, `object_type`, `budget`) |
| GET | `/tasks/:id` | anyone | task plus every attempt with reports and evidence |
| GET | `/tasks/:id/recommend` | anyone | providers ranked by expected cost, with skip reasons |
| POST | `/providers/:id/jobs` | payer | without `X-PAYMENT`: 402 + quote; with it: 201 locked or 202 waiting for approval |
| POST | `/jobs/:id/approve` | operator or payer signature | approve a waiting job |
| POST | `/jobs/:id/reject` | operator | reject a waiting job |
| GET | `/jobs/next` | provider | claim the next locked job, with task context |
| POST | `/jobs/:id/report` | provider | `done` (goes to verification) or `failed` (refunds) |
| POST | `/jobs/:id/evidence` | verifier | `done`, `confidence`, `reason`, optional `image` data URL |
| POST | `/jobs/:id/resolve` | operator | release or refund a job the verifier was unsure about |
| GET | `/ledger`, `/ledger/verify`, `/accounts` | anyone | ledger and balances |
| GET | `/events?stream=1` | anyone | live timeline (server-sent events) |

## Hardware and models

- PineaCAM (OpenBMB, Sipeed MaixCAM2) as the independent verifier camera, calling MiniCPM-V through the MAP API.
- Seeed reBot Arm B601 as a robot provider when available; a simulated arm otherwise.
- OpenClaw 2026.12.1 with DeepSeek as the agent model.

## License

MIT
