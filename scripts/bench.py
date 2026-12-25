#!/usr/bin/env python3
"""Measure the real daemon with the mock harness: memory, turn overhead and streaming.

    cargo build --release && scripts/bench.py target/release [other/bin/dir ...]

Each directory holds `omni` and `omni-plugin-mock`. The mock answers at once, so a turn's time is
Omni's own overhead. Pass --mock to use one mock build for every directory being compared.
"""
import argparse, json, os, shutil, signal, socket, statistics, subprocess, tempfile, time

ap = argparse.ArgumentParser()
ap.add_argument("dirs", nargs="+")
ap.add_argument("--mock")
ap.add_argument("--sessions", type=int, default=200)
ap.add_argument("--turns", type=int, default=30)
ap.add_argument("--history", type=int, default=20000, help="events in the long session")
ap.add_argument("--chunks", type=int, default=20000)
args = ap.parse_args()
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Daemon:
    def __init__(self, bin_dir, home):
        self.exe, self.home = os.path.join(bin_dir, "omni"), home
        self.env = {**os.environ, "OMNI_HOME": home, "OMNI_SKIP_SHELL_ENV": "1", "SILICON_HOME": home}

    def start(self):
        began = time.perf_counter()
        self.proc = subprocess.Popen([self.exe, "daemon", "--no-dashboard"], env=self.env,
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.settimeout(30)
        while True:
            assert self.proc.poll() is None, "the daemon exited"
            try:
                self.sock.connect(os.path.join(self.home, "omni.sock"))
                break
            except OSError:
                time.sleep(0.002)
        ready = (time.perf_counter() - began) * 1000
        self.file, self.id = self.sock.makefile("rb"), 0
        self.call("initialize", {"protocolVersion": 1, "clientCapabilities": {}})
        return ready

    def call(self, method, params):
        self.id += 1
        self.sock.sendall((json.dumps({"jsonrpc": "2.0", "id": self.id, "method": method, "params": params}) + "\n").encode())
        self.updates = 0
        for line in self.file:
            if b'"session/update"' in line:
                self.updates += 1
                continue
            msg = json.loads(line)
            if msg.get("id") == self.id:
                assert "error" not in msg, msg
                return msg["result"]
        raise SystemExit("the daemon closed the connection")

    def new(self):
        return self.call("session/new", {"cwd": self.home, "mcpServers": [], "_meta": {"omni": {"model": "m/mock-smart"}}})["sessionId"]

    def prompt(self, sid, text="stream:1"):  # other prompts make the mock repeat its whole history
        began = time.perf_counter()
        self.call("session/prompt", {"sessionId": sid, "prompt": [{"type": "text", "text": text}]})
        return (time.perf_counter() - began) * 1000

    def rss(self):
        """(daemon, everything it started) in MB."""
        rows = [list(map(int, r.split())) for r in
                subprocess.check_output(["ps", "-axo", "pid=,ppid=,rss="], text=True).splitlines()]
        family = {self.proc.pid}
        for _ in range(4):
            family |= {pid for pid, parent, _ in rows if parent in family}
        size = {pid: kb / 1024 for pid, _, kb in rows}
        return size[self.proc.pid], sum(size[p] for p in family if p in size) - size[self.proc.pid]

    def cpu(self):
        """CPU seconds the daemon has used."""
        spent = subprocess.check_output(["ps", "-o", "time=", "-p", str(self.proc.pid)], text=True).strip()
        return sum(float(part) * 60 ** i for i, part in enumerate(reversed(spent.replace("-", ":").split(":"))))

    def stop(self):
        self.sock.close()
        self.proc.send_signal(signal.SIGTERM)
        self.proc.wait(20)


def median(values):
    return statistics.median(values)


def measure(bin_dir):
    out, home = {}, tempfile.mkdtemp(prefix="ob-")
    try:
        plugin = os.path.join(home, "plugins", "mock")
        os.makedirs(plugin)
        shutil.copy(os.path.join(REPO, "plugins/mock/plugin.toml"), plugin)
        shutil.copy(args.mock or os.path.join(bin_dir, "omni-plugin-mock"), os.path.join(plugin, "omni-plugin-mock"))
        d = Daemon(bin_dir, home)
        out["start ms"] = d.start()
        out["daemon MB, idle"] = d.rss()[0]
        subprocess.run([d.exe, "account", "create", "m", "--plugin", "mock"], env=d.env, check=True, capture_output=True)

        sid = d.new()
        out["first turn ms"] = d.prompt(sid)
        out["turn ms"] = median([d.prompt(sid) for _ in range(args.turns)])

        began, cpu = time.perf_counter(), d.cpu()
        for _ in range(3):
            d.prompt(sid, f"stream:{args.chunks}")
        out["stream chunks/s"] = 3 * args.chunks / (time.perf_counter() - began)
        out["daemon CPU us per chunk"] = (d.cpu() - cpu) * 1e6 / (3 * args.chunks)
        out["stream chunks lost"] = max(0, args.chunks - d.updates)

        before = d.rss()[0]
        out["session/new ms"] = median([(lambda t: (d.new(), (time.perf_counter() - t) * 1000)[1])(time.perf_counter())
                                        for _ in range(args.sessions)])
        out["daemon KB per open session"] = (d.rss()[0] - before) * 1024 / args.sessions
        out["helpers MB, one warm harness"] = d.rss()[1]

        # A long conversation: extend the log on disk, then continue it.
        long = d.new()
        d.prompt(long)
        d.stop()
        meta_path, log = (os.path.join(home, "sessions", long + s) for s in (".meta.json", ".jsonl"))
        meta = json.load(open(meta_path))
        with open(log, "a") as f:
            for seq in range(meta["nextSeq"], meta["nextSeq"] + args.history):
                f.write(json.dumps({"v": 1, "seq": seq, "turn": 0, "session_id": long, "at": meta["createdAt"],
                                    "account_id": "m", "plugin_id": "mock", "model": "mock-smart", "type": "text",
                                    "blocks": [{"type": "text", "text": "x" * 400}]}) + "\n")
        meta["nextSeq"] += args.history
        meta["bindings"]["m"]["syncedSeq"] = meta["nextSeq"] - 1
        json.dump(meta, open(meta_path, "w"))
        d.start()
        d.prompt(long)
        out[f"turn ms, {args.history} events"] = median([d.prompt(long) for _ in range(args.turns // 3)])
        out["daemon MB, after long session"] = d.rss()[0]
        d.stop()
    finally:
        if "d" in locals() and d.proc.poll() is None:
            d.proc.kill()
        shutil.rmtree(home, ignore_errors=True)
    return out


results = [measure(d) for d in args.dirs]
print(f"{'':32}" + "".join(f"{os.path.basename(os.path.normpath(d))[:14]:>15}" for d in args.dirs))
for key in results[0]:
    print(f"{key:32}" + "".join(f"{r[key]:15.1f}" for r in results))
