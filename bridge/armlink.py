#!/usr/bin/env python3
"""
armlink: connect the host computer (OpenClaw + A2R) to a robot arm plugged into another computer.

The arm computer opens an outbound WebSocket to the host, so only the host needs an open port.
On the host, armlink serves the same small HTTP API as Seeed's rebot_arm_service on 127.0.0.1
(/healthz, /state, /mission/teddy/start|status|stop), so providers/rebot_adapter.py works unchanged
with REBOT_URL=http://127.0.0.1:8100.

    host (OpenClaw, A2R, adapter)                       arm computer
    rebot_adapter.py --HTTP--> armlink server  <==WebSocket==  armlink client --> arm (rebot_arm_service / your script)

Safety: the host can only ask for a mission by name. The arm computer runs only missions on its own
allowlist and builds the arm request itself; the host cannot send joint angles, poses or commands.
Ctrl+C on the arm computer stops the running mission and exits. "stop" from the host is always allowed.

Standard library only (Python 3.8+). One file: send the same file to the arm computer.

Host:
  python armlink.py server [--ws-port 8765] [--http-port 8100] [--token TOKEN]
Arm computer (pick one backend):
  python armlink.py client --server ws://HOST_IP:8765 --token TOKEN --backend http [--arm-url http://127.0.0.1:8000] [--allow default]
  python armlink.py client --server ws://HOST_IP:8765 --token TOKEN --backend cmd --config missions.json
  python armlink.py client --server ws://HOST_IP:8765 --token TOKEN --backend mock      # no arm, connection test only
"""
import argparse
import base64
import hashlib
import hmac
import json
import os
import secrets
import socket
import socketserver
import struct
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VERSION = "1"
GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
OP_CONT, OP_TEXT, OP_BIN, OP_CLOSE, OP_PING, OP_PONG = 0x0, 0x1, 0x2, 0x8, 0x9, 0xA
MAX_MSG = 1 << 20
PING_EVERY = 10
DEAD_AFTER = 35


def log(msg):
    print(time.strftime("%H:%M:%S"), msg, flush=True)


# ------------------------------------------------------------------ minimal WebSocket (RFC 6455)

def ws_accept(key):
    return base64.b64encode(hashlib.sha1((key + GUID).encode()).digest()).decode()


def recv_exact(sock, n):
    buf = bytearray()
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("connection closed")
        buf += chunk
    return bytes(buf)


def read_frame(sock):
    b1, b2 = recv_exact(sock, 2)
    fin, op, masked, n = b1 & 0x80, b1 & 0x0F, b2 & 0x80, b2 & 0x7F
    if n == 126:
        n = struct.unpack("!H", recv_exact(sock, 2))[0]
    elif n == 127:
        n = struct.unpack("!Q", recv_exact(sock, 8))[0]
    if n > MAX_MSG:
        raise ConnectionError("frame too large")
    mask = recv_exact(sock, 4) if masked else None
    data = recv_exact(sock, n) if n else b""
    if mask:
        data = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
    return bool(fin), op, data


def encode_frame(op, data, mask):
    head = bytearray([0x80 | op])
    n, mbit = len(data), (0x80 if mask else 0)
    if n < 126:
        head.append(mbit | n)
    elif n < 65536:
        head.append(mbit | 126)
        head += struct.pack("!H", n)
    else:
        head.append(mbit | 127)
        head += struct.pack("!Q", n)
    if mask:
        key = os.urandom(4)
        head += key
        data = bytes(b ^ key[i % 4] for i, b in enumerate(data))
    return bytes(head) + data


class WSConn:
    """One WebSocket connection carrying JSON text messages. Clients mask their frames (RFC 6455)."""

    def __init__(self, sock, is_client):
        self.sock, self.mask = sock, is_client
        self.lock = threading.Lock()
        self.last_pong = time.time()
        self.closed = False

    def _send(self, op, data=b""):
        with self.lock:
            self.sock.sendall(encode_frame(op, data, self.mask))

    def send_json(self, obj):
        self._send(OP_TEXT, json.dumps(obj).encode())

    def ping(self):
        self._send(OP_PING, b"hb")

    def recv_json(self):
        """Next JSON message; answers pings itself. Returns None when the other side closes."""
        parts, size = [], 0
        while True:
            fin, op, data = read_frame(self.sock)
            if op == OP_PING:
                self._send(OP_PONG, data)
            elif op == OP_PONG:
                self.last_pong = time.time()
            elif op == OP_CLOSE:
                try:
                    self._send(OP_CLOSE, data[:2])
                except OSError:
                    pass
                return None
            else:
                parts.append(data)
                size += len(data)
                if size > MAX_MSG:
                    raise ConnectionError("message too large")
                if fin:
                    return json.loads(b"".join(parts).decode())

    def close(self):
        if self.closed:
            return
        self.closed = True
        try:
            self._send(OP_CLOSE, struct.pack("!H", 1000))
        except OSError:
            pass
        try:
            self.sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        self.sock.close()


def read_http_head(sock, limit=16384):
    raw = b""
    while b"\r\n\r\n" not in raw:
        chunk = sock.recv(4096)
        if not chunk:
            raise ConnectionError("connection closed during handshake")
        raw += chunk
        if len(raw) > limit:
            raise ConnectionError("handshake too large")
    head = raw.split(b"\r\n\r\n", 1)[0].decode("latin-1").split("\r\n")
    headers = {}
    for line in head[1:]:
        if ":" in line:
            k, v = line.split(":", 1)
            headers[k.strip().lower()] = v.strip()
    return head[0], headers


def ws_connect(url, timeout=10):
    u = urllib.parse.urlparse(url)
    if u.scheme != "ws" or not u.hostname:
        raise ValueError(f"server address must look like ws://HOST_IP:8765, got {url!r}")
    port = u.port or 80
    sock = socket.create_connection((u.hostname, port), timeout=timeout)
    key = base64.b64encode(os.urandom(16)).decode()
    sock.sendall((f"GET {u.path or '/'} HTTP/1.1\r\nHost: {u.hostname}:{port}\r\nUpgrade: websocket\r\n"
                  f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
    status, headers = read_http_head(sock)
    if status.split(" ")[1:2] != ["101"]:
        sock.close()
        raise ConnectionError(f"host refused the WebSocket handshake: {status}")
    if headers.get("sec-websocket-accept") != ws_accept(key):
        sock.close()
        raise ConnectionError("bad WebSocket handshake answer")
    return WSConn(sock, is_client=True)


def http_json(method, url, body=None, timeout=15):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={"content-type": "application/json"})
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
    except (urllib.error.URLError, OSError) as e:
        return 502, {"ok": False, "error": f"cannot reach {url}: {getattr(e, 'reason', e)}"}


# ------------------------------------------------------------------ host side

class Hub:
    """The connected arm computer (at most one) and the calls waiting for its answers."""

    def __init__(self, token):
        self.token = token
        self.lock = threading.Lock()
        self.conn = None
        self.info = {"connected": False}
        self.pending = {}
        self.next_id = 0

    def attach(self, conn, info):
        with self.lock:
            old, self.conn, self.info = self.conn, conn, dict(info, connected=True)
        if old:
            log("a new arm computer connected; dropping the previous connection")
            old.close()

    def detach(self, conn):
        with self.lock:
            if self.conn is not conn:
                return
            self.conn = None
            self.info = dict(self.info, connected=False, disconnected_at=time.strftime("%H:%M:%S"))
            waiting, self.pending = self.pending, {}
        for slot in waiting.values():
            slot[1] = (503, {"ok": False, "error": "arm computer disconnected"})
            slot[0].set()
        log("arm computer disconnected")

    def status(self):
        with self.lock:
            return dict(self.info)

    def call(self, op, args=None, timeout=20):
        with self.lock:
            conn = self.conn
            if conn is None:
                return 503, {"ok": False, "error": "arm computer not connected"}
            self.next_id += 1
            cid = self.next_id
            slot = [threading.Event(), None]
            self.pending[cid] = slot
        try:
            conn.send_json({"type": "call", "id": cid, "op": op, "args": args or {}})
        except OSError as e:
            with self.lock:
                self.pending.pop(cid, None)
            return 503, {"ok": False, "error": f"send failed: {e}"}
        if not slot[0].wait(timeout):
            with self.lock:
                self.pending.pop(cid, None)
            return 504, {"ok": False, "error": f"arm computer did not answer {op} within {timeout}s"}
        return slot[1]

    def resolve(self, msg):
        with self.lock:
            slot = self.pending.pop(msg.get("id"), None)
        if slot:
            slot[1] = (int(msg.get("status", 500)), msg.get("body"))
            slot[0].set()


class WSHandler(socketserver.BaseRequestHandler):
    def handle(self):
        hub, sock, peer = self.server.hub, self.request, self.client_address[0]
        sock.settimeout(10)
        try:
            _, headers = read_http_head(sock)
        except (OSError, ConnectionError):
            return
        if headers.get("upgrade", "").lower() != "websocket" or "sec-websocket-key" not in headers:
            body = b"armlink: WebSocket endpoint for the arm computer\n"
            sock.sendall(b"HTTP/1.1 400 Bad Request\r\nContent-Type: text/plain\r\nContent-Length: %d\r\n\r\n%s" % (len(body), body))
            return
        sock.sendall(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                      f"Sec-WebSocket-Accept: {ws_accept(headers['sec-websocket-key'])}\r\n\r\n").encode())
        conn = WSConn(sock, is_client=False)
        attached = False
        try:
            hello = conn.recv_json()
            if not hello or hello.get("type") != "hello" or not hmac.compare_digest(str(hello.get("token", "")), hub.token):
                log(f"refused {peer}: wrong token")
                conn.send_json({"type": "error", "error": "wrong token"})
                return
            info = {"name": str(hello.get("name", "?"))[:60], "backend": hello.get("backend"),
                    "missions": hello.get("missions"), "address": peer, "since": time.strftime("%H:%M:%S")}
            hub.attach(conn, info)
            attached = True
            conn.send_json({"type": "welcome", "version": VERSION})
            log(f"arm computer connected: {info['name']} at {peer}, backend {info['backend']}, missions {info['missions']}")
            sock.settimeout(DEAD_AFTER + 10)
            while True:
                msg = conn.recv_json()
                if msg is None:
                    break
                if msg.get("type") == "result":
                    hub.resolve(msg)
                elif msg.get("type") == "log":
                    log(f"[arm] {str(msg.get('text'))[:300]}")
        except (OSError, ConnectionError, ValueError) as e:
            if attached:
                log(f"connection to {peer} ended: {e}")
        finally:
            if attached:
                hub.detach(conn)
            conn.close()


class WSServer(socketserver.ThreadingTCPServer):
    daemon_threads = True
    allow_reuse_address = True


class ApiHandler(BaseHTTPRequestHandler):
    """Same paths as rebot_arm_service, answered by the arm computer over the WebSocket."""

    def _send(self, status, body):
        raw = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        hub, path = self.server.hub, self.path.split("?")[0]
        if path == "/bridge/status":
            return self._send(200, hub.status())
        ops = {"/healthz": "healthz", "/state": "state", "/mission/teddy/status": "mission_status"}
        if path in ops:
            return self._send(*hub.call(ops[path]))
        self._send(404, {"error": "not found"})

    def do_POST(self):
        hub, path = self.server.hub, self.path.split("?")[0]
        n = int(self.headers.get("content-length") or 0)
        if n > 65536:
            return self._send(413, {"error": "body too large"})
        try:
            body = json.loads(self.rfile.read(n) or b"{}")
        except ValueError:
            return self._send(400, {"error": "invalid JSON"})
        if path == "/mission/teddy/start":
            # Only the mission name crosses the link; the arm computer builds the arm request itself.
            mission = str(body.get("mission_cfg_path") or body.get("mission") or "default")
            log(f"mission start requested: {mission}")
            return self._send(*hub.call("mission_start", {"mission": mission}))
        if path == "/mission/teddy/stop":
            log("mission stop requested")
            return self._send(*hub.call("mission_stop"))
        self._send(404, {"error": "not found"})

    def log_message(self, *args):
        pass


def pinger(hub, stop):
    while not stop.wait(PING_EVERY):
        with hub.lock:
            conn = hub.conn
        if conn is None:
            continue
        if time.time() - conn.last_pong > DEAD_AFTER:
            log("arm computer stopped answering pings; closing the connection")
            conn.close()
            continue
        try:
            conn.ping()
        except OSError:
            conn.close()


def start_server(token, ws_host="0.0.0.0", ws_port=8765, http_host="127.0.0.1", http_port=8100):
    hub = Hub(token)
    ws = WSServer((ws_host, ws_port), WSHandler)
    ws.hub = hub
    api = ThreadingHTTPServer((http_host, http_port), ApiHandler)
    api.daemon_threads = True
    api.hub = hub
    stop = threading.Event()
    for target, args in ((ws.serve_forever, ()), (api.serve_forever, ()), (pinger, (hub, stop))):
        threading.Thread(target=target, args=args, daemon=True).start()

    def shutdown():
        stop.set()
        with hub.lock:
            conn = hub.conn
        if conn:
            conn.close()
        ws.shutdown()
        api.shutdown()
        ws.server_close()
        api.server_close()

    return hub, ws.server_address[1], api.server_address[1], shutdown


def local_ips():
    ips = set()
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except OSError:
        pass
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))  # no packet is sent; this only picks the outgoing interface
        ips.add(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    return sorted(ip for ip in ips if not ip.startswith("127."))


def load_token(given):
    if given:
        return given, None
    if os.environ.get("ARMLINK_TOKEN"):
        return os.environ["ARMLINK_TOKEN"], None
    path = os.path.join(os.path.expanduser("~"), ".a2r", "armlink_token")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return f.read().strip(), path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    token = secrets.token_urlsafe(12)
    with open(path, "w", encoding="utf-8") as f:
        f.write(token)
    return token, path


def run_server(a):
    token, path = load_token(a.token)
    _, ws_port, http_port, shutdown = start_server(token, ws_port=a.ws_port, http_port=a.http_port)
    log(f"armlink server {VERSION}: WebSocket for the arm computer on port {ws_port}; local HTTP API on http://127.0.0.1:{http_port}")
    for ip in local_ips():
        log(f"  arm computer connects to: ws://{ip}:{ws_port}")
    log(f"  token: {token}" + (f"  (saved in {path})" if path else ""))
    log(f"  adapter: REBOT_URL=http://127.0.0.1:{http_port}   status: http://127.0.0.1:{http_port}/bridge/status")
    log("waiting for the arm computer... (Ctrl+C to quit)")
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        log("shutting down")
        shutdown()


# ------------------------------------------------------------------ arm side: backends

MISSION_BODY = {"motion_enabled": True, "opencv_preview": False, "debug_mode": False, "move_to_overhead": True}


class HttpBackend:
    """Forward to Seeed's rebot_arm_service running on this (the arm) computer."""
    name = "http"

    def __init__(self, arm_url, allow):
        self.arm = arm_url.rstrip("/")
        self.allow = allow

    def missions(self):
        return sorted(self.allow)

    def healthz(self):
        return http_json("GET", f"{self.arm}/healthz")

    def state(self):
        return http_json("GET", f"{self.arm}/state")

    def mission_start(self, mission):
        body = dict(MISSION_BODY)
        if mission != "default":
            body["mission_cfg_path"] = mission
        return http_json("POST", f"{self.arm}/mission/teddy/start", body, timeout=30)

    def mission_status(self):
        return http_json("GET", f"{self.arm}/mission/teddy/status")

    def mission_stop(self):
        return http_json("POST", f"{self.arm}/mission/teddy/stop", {})


class CmdBackend:
    """Run a command per mission, defined in a JSON file on this computer, e.g.
    {"missions": {"default": ["python", "grasp.py"]}, "stop": ["python", "stop.py"], "healthz": ["python", "check.py"]}
    No shell is used; the host only picks a mission name from this file."""
    name = "cmd"

    def __init__(self, config_path):
        with open(config_path, encoding="utf-8") as f:
            cfg = json.load(f)
        self.cmds = {str(k): [str(x) for x in v] for k, v in cfg.get("missions", {}).items()}
        if not self.cmds:
            raise SystemExit(f"{config_path}: no missions defined")
        self.stop_cmd = cfg.get("stop")
        self.health_cmd = cfg.get("healthz")
        self.cwd = os.path.dirname(os.path.abspath(config_path))
        self.proc, self.current, self.last_error, self.last_action, self.output = None, None, None, None, []
        self.lock = threading.Lock()

    def missions(self):
        return sorted(self.cmds)

    def _running(self):
        return self.proc is not None and self.proc.poll() is None

    def _collect(self, proc):
        for line in proc.stdout:
            self.output = (self.output + [line.rstrip()])[-20:]
        proc.stdout.close()
        rc = proc.wait()
        with self.lock:
            if proc is self.proc:
                self.last_error = None if rc == 0 else f"exit code {rc}: " + " | ".join(self.output[-3:])
                self.last_action = f"{self.current} finished (exit {rc})"

    def healthz(self):
        if self.health_cmd:
            r = subprocess.run(self.health_cmd, cwd=self.cwd, capture_output=True, text=True, timeout=30)
            return (200 if r.returncode == 0 else 503), {"ok": r.returncode == 0, "backend": "cmd", "output": (r.stdout + r.stderr)[-300:]}
        return 200, {"ok": True, "backend": "cmd", "missions": self.missions()}

    def state(self):
        return 200, {"backend": "cmd", "running": self._running(), "mission": self.current}

    def mission_start(self, mission):
        with self.lock:
            if self._running():
                return 409, {"ok": False, "error": f"mission {self.current} is still running"}
            self.current, self.last_error, self.output = mission, None, []
            self.last_action = f"{mission} started"
            self.proc = subprocess.Popen(self.cmds[mission], cwd=self.cwd, stdout=subprocess.PIPE,
                                         stderr=subprocess.STDOUT, text=True, errors="replace")
            threading.Thread(target=self._collect, args=(self.proc,), daemon=True).start()
        return 200, {"ok": True, "mission": mission}

    def mission_status(self):
        with self.lock:
            return 200, {"running": self._running(), "mission": self.current,
                         "last_action": self.last_action, "last_error": self.last_error}

    def mission_stop(self):
        with self.lock:
            if self._running():
                self.proc.terminate()
                self.last_error = "stopped"
        if self.stop_cmd:
            subprocess.run(self.stop_cmd, cwd=self.cwd, timeout=30)
        return 200, {"ok": True}


class MockBackend:
    """No arm: pretends each mission takes a few seconds. For testing the link."""
    name = "mock"

    def __init__(self, seconds=3.0, fail=False, allow=("default",)):
        self.seconds, self.fail, self.allow = seconds, fail, set(allow)
        self.started, self.current, self.stopped = None, None, False

    def missions(self):
        return sorted(self.allow)

    def _running(self):
        return self.started is not None and not self.stopped and time.time() - self.started < self.seconds

    def healthz(self):
        return 200, {"ok": True, "backend": "mock"}

    def state(self):
        return 200, {"backend": "mock", "running": self._running(), "joints_deg": [0, -30, 60, 0, 45, 0]}

    def mission_start(self, mission):
        if self._running():
            return 409, {"ok": False, "error": "mission still running"}
        self.started, self.current, self.stopped = time.time(), mission, False
        return 200, {"ok": True, "mission": mission}

    def mission_status(self):
        running = self._running()
        err = None
        if not running and self.started is not None:
            err = "stopped" if self.stopped else ("simulated failure" if self.fail else None)
        return 200, {"running": running, "mission": self.current,
                     "last_action": None if self.started is None else f"{self.current} (mock)", "last_error": err}

    def mission_stop(self):
        self.stopped = True
        return 200, {"ok": True}


def dispatch(backend, op, args):
    if op == "healthz":
        return backend.healthz()
    if op == "state":
        return backend.state()
    if op == "mission_status":
        return backend.mission_status()
    if op == "mission_stop":
        return backend.mission_stop()
    if op == "mission_start":
        mission = str(args.get("mission") or "default")
        if mission not in backend.missions():
            return 403, {"ok": False, "error": f"mission '{mission}' is not on this computer's allowlist {backend.missions()}"}
        return backend.mission_start(mission)
    return 400, {"ok": False, "error": f"unknown op {op!r}"}


class WrongToken(Exception):
    pass


class Client:
    """Arm side: keeps a WebSocket to the host open (reconnecting as needed) and answers its calls."""

    def __init__(self, url, token, backend, name):
        self.url, self.token, self.backend, self.name = url, token, backend, name
        self.stop = threading.Event()
        self.connected = threading.Event()
        self.conn = None

    def run(self):
        delay = 1
        while not self.stop.is_set():
            try:
                self._session()
                delay = 1
            except WrongToken:
                raise
            except (OSError, ConnectionError, ValueError) as e:
                if self.stop.is_set():
                    break
                log(f"not connected to the host ({e}); retrying in {delay}s")
            self.connected.clear()
            if self.stop.wait(delay):
                break
            delay = min(delay * 2, 10)

    def _session(self):
        conn = ws_connect(self.url)
        self.conn = conn
        try:
            conn.send_json({"type": "hello", "token": self.token, "name": self.name,
                            "backend": self.backend.name, "missions": self.backend.missions()})
            first = conn.recv_json()
            if not first or first.get("type") != "welcome":
                if first and first.get("error") == "wrong token":
                    raise WrongToken("the host refused the token")
                raise ConnectionError(f"host refused the connection: {first}")
            conn.sock.settimeout(DEAD_AFTER + 10)
            self.connected.set()
            log(f"connected to the host {self.url}; waiting for jobs (Ctrl+C stops the arm and exits)")
            while not self.stop.is_set():
                msg = conn.recv_json()
                if msg is None:
                    raise ConnectionError("host closed the connection")
                if msg.get("type") == "call":
                    threading.Thread(target=self._answer, args=(conn, msg), daemon=True).start()
        finally:
            conn.close()

    def _answer(self, conn, msg):
        op, args = msg.get("op"), msg.get("args") or {}
        if op in ("mission_start", "mission_stop", "state"):
            log(f"host asks: {op} {json.dumps(args) if args else ''}")
        try:
            status, body = dispatch(self.backend, op, args)
        except Exception as e:  # report, never crash the link
            status, body = 500, {"ok": False, "error": f"{type(e).__name__}: {e}"}
        if op in ("mission_start", "mission_stop") or status >= 400:
            log(f"  -> {status} {json.dumps(body)[:200]}")
        try:
            conn.send_json({"type": "result", "id": msg.get("id"), "status": status, "body": body})
        except OSError:
            pass

    def close(self):
        self.stop.set()
        if self.conn:
            self.conn.close()


def make_backend(a):
    allow = [m.strip() for m in a.allow.split(",") if m.strip()]
    if a.backend == "http":
        return HttpBackend(a.arm_url, allow)
    if a.backend == "cmd":
        if not a.config:
            raise SystemExit("--backend cmd needs --config missions.json")
        return CmdBackend(a.config)
    return MockBackend(seconds=a.mock_seconds, fail=a.mock_fail, allow=allow)


def run_client(a):
    backend = make_backend(a)
    log(f"armlink client {VERSION}: backend {backend.name}, missions {backend.missions()}, host {a.server}")
    if backend.name == "http":
        s, out = backend.healthz()
        log(f"local arm service {a.arm_url}/healthz -> {s} {json.dumps(out)[:200]}")
    client = Client(a.server, a.token, backend, a.name)
    try:
        client.run()
    except WrongToken as e:
        log(f"{e}. Check the token printed by the host.")
        sys.exit(2)
    except KeyboardInterrupt:
        log("Ctrl+C: stopping the arm and exiting")
        try:
            backend.mission_stop()
        except Exception as e:
            log(f"stop failed: {e}")
        client.close()


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="role", required=True)
    s = sub.add_parser("server", help="run on the host (OpenClaw + A2R computer)")
    s.add_argument("--ws-port", type=int, default=8765)
    s.add_argument("--http-port", type=int, default=8100)
    s.add_argument("--token", help="shared secret; default: ARMLINK_TOKEN or ~/.a2r/armlink_token (created if missing)")
    c = sub.add_parser("client", help="run on the computer the arm is plugged into")
    c.add_argument("--server", required=True, help="ws://HOST_IP:8765")
    c.add_argument("--token", required=True)
    c.add_argument("--backend", choices=["http", "cmd", "mock"], default="http")
    c.add_argument("--arm-url", default="http://127.0.0.1:8000", help="rebot_arm_service on this computer (backend http)")
    c.add_argument("--allow", default="default", help="comma-separated mission names this computer will run (backends http, mock)")
    c.add_argument("--config", help="missions JSON (backend cmd)")
    c.add_argument("--name", default=socket.gethostname())
    c.add_argument("--mock-seconds", type=float, default=3.0)
    c.add_argument("--mock-fail", action="store_true", help="mock missions report an error")
    a = p.parse_args()
    run_server(a) if a.role == "server" else run_client(a)


if __name__ == "__main__":
    main()
