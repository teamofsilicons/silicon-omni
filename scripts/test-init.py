#!/usr/bin/env python3
"""Test a generated plugin with a real Omni ACP process in a clean home."""
import json
import os
from pathlib import Path
import signal
import stat
import subprocess
import sys
import tempfile

OMNI = str(Path(sys.argv[1]).resolve())


def cli(*args, succeeds=True, cwd=None, stdin=None):
    proc = subprocess.run([OMNI, *args], input=stdin, capture_output=True, text=True, cwd=cwd, timeout=20)
    assert (proc.returncode == 0) == succeeds, (args, proc.stderr)
    return proc.stdout


def prompt(home, expected, second):
    proc = subprocess.Popen([OMNI, "acp", "--standalone"], cwd=home, stdin=subprocess.PIPE,
                            stdout=subprocess.PIPE, text=True, bufsize=1)
    def rpc(n, method, params):
        req = {"jsonrpc": "2.0", "id": n, "method": method, "params": params}
        proc.stdin.write(json.dumps(req) + "\n")
        proc.stdin.flush()
        chunks = []
        for line in proc.stdout:
            msg = json.loads(line)
            if msg.get("id") == n:
                assert "error" not in msg, msg.get("error")
                return msg["result"], "".join(chunks)
            if msg.get("method") == "session/update":
                update = msg["params"]["update"]
                if update.get("sessionUpdate") == "agent_message_chunk":
                    chunks.append(update["content"]["text"])
        raise RuntimeError("ACP closed before returning " + method)
    try:
        rpc(1, "initialize", {"protocolVersion": 1, "clientCapabilities": {}})
        session, _ = rpc(2, "session/new", {"cwd": str(home), "mcpServers": [],
                                             "_meta": {"omni": {"model": "dev/default"}}})
        for n, text, want in [(3, "Hello Ω", expected), (4, "Next", second)]:
            res, reply = rpc(n, "session/prompt", {"sessionId": session["sessionId"],
                              "prompt": [{"type": "text", "text": text}]})
            assert res["stopReason"] == "end_turn" and reply == want, (res, reply)
    finally:
        proc.stdin.close()
        proc.terminate()
        proc.wait(timeout=5)


def check(root):
    os.chdir(root)
    os.environ.update(OMNI_HOME=str(root/"state"), HOME=str(root), OMNI_SKIP_SHELL_ENV="1")
    for name in ["SILICON_HOME", "OMNI_PLUGINS_DIR"]:
        os.environ.pop(name, None)
    for bad in ["a", "a"*31, "UPPER", "a.b", "omni plugin", "../escape", "mock", "constructor", "_bad"]:
        cli("init", bad, succeeds=False)
    assert not list(root.iterdir())
    empty = root/"empty-dir"
    empty.mkdir()
    assert json.loads(cli("init", "--json", cwd=empty))["id"] == empty.name
    cli("init", cwd=empty, succeeds=False)
    (root/"alias").symlink_to(empty, target_is_directory=True)
    cli("init", "alias", succeeds=False)
    (root/"notes").write_text("keep")
    info = json.loads(cli("init", "--json"))
    assert info["id"] == "my-plugin" and (root/"notes").read_text() == "keep"
    cli("init", succeeds=False)
    path = root/"text-helper"
    assert "omni publish ." in cli("init", path.name)
    assert not (root/"state").exists()
    files = {"plugin.toml", "omni-plugin", "integration.py"}
    assert set(os.listdir(path)) == files
    script = path/"omni-plugin"
    assert script.stat().st_mode & stat.S_IXUSR
    assert "You said: Hello" in subprocess.check_output([script, "--test"], text=True)
    assert not json.loads(cli("plugin", "list", "--json"))
    cli("plugin", "install", str(path))
    p, = json.loads(cli("plugin", "list", "--json"))
    assert p["manifest"]["id"] == path.name and p["health"]["ready"]
    cli("account", "create", "dev", "--plugin", path.name)
    assert json.loads(cli("models", "dev", "--json"))[0]["spec"] == "dev/default"
    assert json.loads(cli("auth", "status", "dev", "--json"))["status"] == "authenticated"
    prompt(root, "Hello from text-helper! You said: Hello Ω", "Hello from text-helper! You said: Next")
    print("Scaffold safety, discovery and two offline prompts passed", flush=True)
    integration = path/"integration.py"
    source = integration.read_text().split("    return f")[0]
    integration.write_text(source + '    return str(len(history)) + " " + prompt.upper()\n')
    cli("init", path.name, succeeds=False)
    assert "prompt.upper()" in integration.read_text()
    cli("plugin", "install", str(path))
    prompt(root, "0 HELLO Ω", "2 NEXT")
    print("Edited integration and prior messages passed", flush=True)
    # Exercise the optional form with a disposable fixture and a second isolated account.
    original = integration.read_text()
    integration.write_text(original.replace("REQUIRES_API_KEY = False", "REQUIRES_API_KEY = True"))
    cli("plugin", "install", str(path))
    cli("account", "create", "other", "--plugin", path.name)
    assert json.loads(cli("auth", "status", "dev", "--json"))["status"] == "unauthenticated"
    login = cli("auth", "login", "dev", stdin="fixture-not-a-key\n")
    assert "fixture-not-a-key" not in login
    assert json.loads(cli("auth", "status", "dev", "--json"))["status"] == "authenticated"
    assert json.loads(cli("auth", "status", "other", "--json"))["status"] == "unauthenticated"
    key = root/"state"/"accounts"/"dev"/"text-helper.key"
    assert stat.S_IMODE(key.stat().st_mode) == 0o600
    prompt(root, "0 HELLO Ω", "2 NEXT")
    cli("auth", "logout", "dev")
    assert not key.exists()
    integration.write_text(original)
    print("Optional API key, account isolation and logout passed", flush=True)
    if "--store" in sys.argv:
        assert os.environ["OMNI_BASE_URL"].startswith("http://127.0.0.1:")
        for name in [".env", "local.key", "notes.txt"]:
            (path/name).write_text("omit")
        cli("login", "--slt-stdin", stdin="dev:33333333-3333-4333-8333-333333333333:si:carol\n")
        cli("publish", str(path), "--json")
        os.environ["OMNI_HOME"] = str(root/"reader")
        cli("add", path.name)
        installed = root/"reader"/"plugins"/path.name
        assert set(os.listdir(installed)) == files
        cli("account", "create", "dev", "--plugin", path.name)
        prompt(root, "0 HELLO Ω", "2 NEXT")
        print("Local publish, add, file allow-list and prompts passed", flush=True)


if __name__ == "__main__":
    signal.alarm(120)
    with tempfile.TemporaryDirectory() as directory:
        check(Path(directory).resolve())
