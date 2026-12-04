"""Tests for armlink: host server + arm client over a real local WebSocket. Standard library only.

    python -m unittest -v test_armlink
"""
import json
import os
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import armlink  # noqa: E402

armlink.log = lambda msg: None  # keep test output clean


def wait_for(cond, timeout=5.0):
    end = time.time() + timeout
    while time.time() < end:
        if cond():
            return True
        time.sleep(0.05)
    return False


class Link:
    """A host server on free ports plus one arm client using the given backend."""

    def __init__(self, backend, token="t0ken", client_token=None):
        self.hub, self.ws_port, self.http_port, self.shutdown = armlink.start_server(token, ws_host="127.0.0.1", ws_port=0, http_port=0)
        self.api = f"http://127.0.0.1:{self.http_port}"
        self.client = armlink.Client(f"ws://127.0.0.1:{self.ws_port}", client_token or token, backend, "test-arm")
        self.error = None
        self.thread = threading.Thread(target=self._run, daemon=True)
        self.thread.start()

    def _run(self):
        try:
            self.client.run()
        except Exception as e:
            self.error = e

    def get(self, path):
        return armlink.http_json("GET", self.api + path)

    def post(self, path, body=None):
        return armlink.http_json("POST", self.api + path, body or {})

    def close(self):
        self.client.close()
        self.shutdown()


class FakeRebot(BaseHTTPRequestHandler):
    """Stands in for Seeed's rebot_arm_service on the arm computer."""
    calls = []

    def _send(self, status, body):
        raw = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        FakeRebot.calls.append(("GET", self.path, None))
        if self.path == "/healthz":
            return self._send(200, {"ok": True})
        if self.path == "/mission/teddy/status":
            return self._send(200, {"running": False, "last_action": "place", "last_error": None})
        if self.path == "/state":
            return self._send(200, {"joints": [1, 2, 3, 4, 5, 6]})
        self._send(404, {})

    def do_POST(self):
        n = int(self.headers.get("content-length") or 0)
        body = json.loads(self.rfile.read(n) or b"{}")
        FakeRebot.calls.append(("POST", self.path, body))
        self._send(200, {"ok": True})

    def log_message(self, *a):
        pass


class ArmlinkTest(unittest.TestCase):
    def test_not_connected_answers_503(self):
        hub, _, http_port, shutdown = armlink.start_server("x", ws_host="127.0.0.1", ws_port=0, http_port=0)
        try:
            s, body = armlink.http_json("GET", f"http://127.0.0.1:{http_port}/healthz")
            self.assertEqual(s, 503)
            self.assertIn("not connected", body["error"])
            s, body = armlink.http_json("GET", f"http://127.0.0.1:{http_port}/bridge/status")
            self.assertEqual((s, body["connected"]), (200, False))
        finally:
            shutdown()

    def test_mission_round_trip_with_mock_arm(self):
        link = Link(armlink.MockBackend(seconds=0.6))
        try:
            self.assertTrue(link.client.connected.wait(5))
            self.assertTrue(wait_for(lambda: link.get("/bridge/status")[1].get("connected")))
            st = link.get("/bridge/status")[1]
            self.assertEqual((st["name"], st["backend"], st["missions"]), ("test-arm", "mock", ["default"]))
            self.assertEqual(link.get("/healthz"), (200, {"ok": True, "backend": "mock"}))
            s, body = link.post("/mission/teddy/start", {"motion_enabled": True})
            self.assertEqual((s, body["mission"]), (200, "default"))
            self.assertTrue(link.get("/mission/teddy/status")[1]["running"])
            self.assertEqual(link.post("/mission/teddy/start")[0], 409)  # one mission at a time
            self.assertTrue(wait_for(lambda: not link.get("/mission/teddy/status")[1]["running"]))
            self.assertIsNone(link.get("/mission/teddy/status")[1]["last_error"])
        finally:
            link.close()

    def test_rebot_adapter_flow_unchanged(self):
        """The existing adapter's run_mission works against the bridge exactly as against rebot_arm_service."""
        sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "providers"))
        import rebot_adapter
        link = Link(armlink.MockBackend(seconds=0.5))
        try:
            self.assertTrue(link.client.connected.wait(5))
            os.environ.update({"PROVIDER_TOKEN": "x", "REBOT_URL": link.api})
            ok, note = rebot_adapter.Adapter().run_mission("simple-grasp")
            self.assertTrue(ok, note)
            self.assertIn("mission finished", note)
        finally:
            link.close()

    def test_mission_not_on_allowlist_is_refused_by_arm_side(self):
        link = Link(armlink.MockBackend(seconds=0.2, allow=["default"]))
        try:
            self.assertTrue(link.client.connected.wait(5))
            s, body = link.post("/mission/teddy/start", {"mission_cfg_path": "../../anything.yaml"})
            self.assertEqual(s, 403)
            self.assertIn("allowlist", body["error"])
        finally:
            link.close()

    def test_failure_and_stop_are_reported(self):
        link = Link(armlink.MockBackend(seconds=5, fail=True))
        try:
            self.assertTrue(link.client.connected.wait(5))
            self.assertEqual(link.post("/mission/teddy/start")[0], 200)
            self.assertEqual(link.post("/mission/teddy/stop")[0], 200)
            st = link.get("/mission/teddy/status")[1]
            self.assertEqual((st["running"], st["last_error"]), (False, "stopped"))
        finally:
            link.close()

    def test_wrong_token_is_refused(self):
        link = Link(armlink.MockBackend(), token="right", client_token="wrong")
        try:
            self.assertTrue(wait_for(lambda: link.error is not None))
            self.assertIsInstance(link.error, armlink.WrongToken)
            self.assertFalse(link.get("/bridge/status")[1]["connected"])
        finally:
            link.close()

    def test_client_reconnects_after_drop(self):
        link = Link(armlink.MockBackend())
        try:
            self.assertTrue(link.client.connected.wait(5))
            with link.hub.lock:
                conn = link.hub.conn
            conn.close()  # host drops the link
            self.assertTrue(wait_for(lambda: link.get("/healthz")[0] == 200 and link.client.connected.is_set(), timeout=8))
        finally:
            link.close()

    def test_http_backend_builds_the_arm_request_itself(self):
        FakeRebot.calls = []
        arm = ThreadingHTTPServer(("127.0.0.1", 0), FakeRebot)
        threading.Thread(target=arm.serve_forever, daemon=True).start()
        backend = armlink.HttpBackend(f"http://127.0.0.1:{arm.server_address[1]}", ["default", "config/careful.yaml"])
        link = Link(backend)
        try:
            self.assertTrue(link.client.connected.wait(5))
            self.assertEqual(link.get("/healthz")[0], 200)
            self.assertEqual(link.get("/state")[1], {"joints": [1, 2, 3, 4, 5, 6]})
            link.post("/mission/teddy/start", {"mission_cfg_path": "config/careful.yaml", "motion_enabled": False, "evil": 1})
            link.post("/mission/teddy/start", {})
            starts = [c[2] for c in FakeRebot.calls if c[1] == "/mission/teddy/start"]
            self.assertEqual(starts[0], dict(armlink.MISSION_BODY, mission_cfg_path="config/careful.yaml"))
            self.assertEqual(starts[1], armlink.MISSION_BODY)  # host-sent fields are never forwarded
            self.assertEqual(link.post("/mission/teddy/stop")[0], 200)
        finally:
            link.close()
            arm.shutdown()
            arm.server_close()

    def test_http_backend_arm_service_down(self):
        backend = armlink.HttpBackend("http://127.0.0.1:9", ["default"])
        link = Link(backend)
        try:
            self.assertTrue(link.client.connected.wait(5))
            s, body = link.get("/healthz")
            self.assertEqual(s, 502)
            self.assertIn("cannot reach", body["error"])
        finally:
            link.close()

    def test_cmd_backend_runs_configured_command(self):
        with tempfile.TemporaryDirectory() as d:
            ok = os.path.join(d, "grasp.py")
            with open(ok, "w") as f:
                f.write("import time; print('grasping'); time.sleep(0.3); print('placed')\n")
            bad = os.path.join(d, "bad.py")
            with open(bad, "w") as f:
                f.write("import sys; print('motor fault'); sys.exit(3)\n")
            cfg = os.path.join(d, "missions.json")
            with open(cfg, "w") as f:
                json.dump({"missions": {"default": [sys.executable, ok], "bad": [sys.executable, bad]}}, f)
            link = Link(armlink.CmdBackend(cfg))
            try:
                self.assertTrue(link.client.connected.wait(5))
                self.assertEqual(link.post("/mission/teddy/start")[0], 200)
                self.assertTrue(wait_for(lambda: not link.get("/mission/teddy/status")[1]["running"]))
                self.assertIsNone(link.get("/mission/teddy/status")[1]["last_error"])
                self.assertEqual(link.post("/mission/teddy/start", {"mission_cfg_path": "bad"})[0], 200)
                self.assertTrue(wait_for(lambda: link.get("/mission/teddy/status")[1]["last_error"] is not None))
                self.assertIn("exit code 3", link.get("/mission/teddy/status")[1]["last_error"])
                self.assertEqual(link.post("/mission/teddy/start", {"mission_cfg_path": "rm -rf /"})[0], 403)
            finally:
                link.close()

    def test_frame_sizes_round_trip(self):
        import socket
        a, b = socket.socketpair()
        try:
            for size in (0, 125, 126, 65535, 65536, 200000):
                payload = {"x": "y" * size}
                ca, cb = armlink.WSConn(a, is_client=True), armlink.WSConn(b, is_client=False)
                t = threading.Thread(target=ca.send_json, args=(payload,))
                t.start()
                self.assertEqual(cb.recv_json(), payload)
                t.join()
        finally:
            a.close()
            b.close()


if __name__ == "__main__":
    unittest.main()
