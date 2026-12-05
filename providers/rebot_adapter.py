#!/usr/bin/env python3
"""
A2R-PaymentProtocol provider adapter for the Seeed reBot Arm B601.

Runs next to Seeed's rebot-arm-service (https://github.com/yuyoujiang/rebot_arm_service), polls the
Bazaar for jobs paid to this arm, runs a predefined grasp mission, and reports done/failed.
The report is only the robot's own claim: funds are released by the independent verifier, not here.

Safety: the agent can never send joint angles or poses through this adapter. Each action maps
to one predefined mission config; anything else is refused and reported as failed (and refunded).

Standard library only.

Environment:
  BAZAAR_URL       e.g. http://127.0.0.1:8787
  PROVIDER_TOKEN   bearer token for provider:arm-cheap (from the Bazaar's secrets.json)
  REBOT_URL        default http://127.0.0.1:8000
  MISSION_MAP      JSON: action id -> mission config path on the arm's machine, e.g.
                   '{"simple-grasp": "config/simple.yaml", "careful-grasp": "config/careful.yaml"}'
                   An empty string value uses the service's default mission config.
                   The action ladder (simple grasp 1 credit, careful grasp 2 credits) is defined in the Bazaar.
  MISSION_TIMEOUT  seconds, default 90

  python3 rebot_adapter.py            # loop
  python3 rebot_adapter.py --check    # only check the arm service is reachable
"""
import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request


def http_json(method, url, body=None, headers=None, timeout=30):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("content-type", "application/json")
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
            return resp.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw)
        except ValueError:
            return e.code, {"error": raw.decode(errors="replace")[:500]}


class Adapter:
    def __init__(self):
        self.bazaar = os.environ.get("BAZAAR_URL", "http://127.0.0.1:8787").rstrip("/")
        self.token = os.environ.get("PROVIDER_TOKEN") or sys.exit("PROVIDER_TOKEN is not set")
        self.rebot = os.environ.get("REBOT_URL", "http://127.0.0.1:8000").rstrip("/")
        self.missions = json.loads(os.environ.get("MISSION_MAP", '{"simple-grasp": "", "careful-grasp": ""}'))
        self.timeout = float(os.environ.get("MISSION_TIMEOUT", "90"))
        self.auth = {"authorization": f"Bearer {self.token}"}

    def report(self, job_id, status, note):
        s, out = http_json("POST", f"{self.bazaar}/jobs/{job_id}/report", {"status": status, "note": note}, self.auth)
        print(f"  reported {status}: HTTP {s} -> {out.get('state') if isinstance(out, dict) else out}", flush=True)

    def run_mission(self, action):
        cfg = self.missions[action]
        body = {"motion_enabled": True, "opencv_preview": False, "debug_mode": False, "move_to_overhead": True}
        if cfg:
            body["mission_cfg_path"] = cfg
        s, out = http_json("POST", f"{self.rebot}/mission/teddy/start", body, timeout=30)
        if s != 200:
            return False, f"mission start failed: HTTP {s} {out}"
        started = time.time()
        last = {}
        while time.time() - started < self.timeout:
            time.sleep(0.5)
            s, last = http_json("GET", f"{self.rebot}/mission/teddy/status")
            if s == 200 and isinstance(last, dict) and not last.get("running", False):
                break
        else:
            http_json("POST", f"{self.rebot}/mission/teddy/stop", {})
            return False, f"mission did not finish within {self.timeout:.0f}s"
        if last.get("last_error"):
            return False, f"arm error: {last['last_error']}"
        # The arm only knows it ran its motion; whether the object ended up in place is for the verifier.
        return True, f"mission finished; last action: {last.get('last_action') or 'n/a'}"

    def handle(self, claim):
        job, task = claim["job"], claim["context"]["task"]
        action = job.get("action", "default")
        print(f"job {job['id']}: {task['description']!r} ({task['object_type']}) via {action}", flush=True)
        if action not in self.missions:
            self.report(job["id"], "failed", f"this arm has no mission configured for action '{action}'")
            return
        ok, note = self.run_mission(action)
        self.report(job["id"], "done" if ok else "failed", note)

    def loop(self, interval):
        print(f"reBot adapter: bazaar {self.bazaar}, arm {self.rebot}, actions {list(self.missions)}", flush=True)
        while True:
            try:
                s, claim = http_json("GET", f"{self.bazaar}/jobs/next", headers=self.auth)
                if s == 200 and claim:
                    self.handle(claim)
                elif s not in (200, 204):
                    print(f"bazaar error {s}: {claim}", flush=True)
            except Exception as e:
                print(f"error: {e}", flush=True)
            time.sleep(interval)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--check", action="store_true", help="check the arm service and exit")
    p.add_argument("--interval", type=float, default=1.0)
    args = p.parse_args()
    if args.check:
        rebot = os.environ.get("REBOT_URL", "http://127.0.0.1:8000").rstrip("/")
        print(http_json("GET", f"{rebot}/healthz"))
        print(http_json("GET", f"{rebot}/state"))
        return
    Adapter().loop(args.interval)


if __name__ == "__main__":
    main()
