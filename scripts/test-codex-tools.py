#!/usr/bin/env python3
"""Exercise the packaged ACP bridge, app server and tool host without an account."""

import json
import os
from pathlib import Path
import shlex
import signal
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Responses(BaseHTTPRequestHandler):
    """Only the model is simulated. The commands and patch must run on disk."""

    def log_message(self, *args):
        pass

    def do_POST(self):
        if self.path != "/v1/responses":
            self.send_error(404)
            return
        body = self.rfile.read(int(self.headers["Content-Length"]))
        if self.server.turn == 0:
            self.server.seeded = b"history-marker" in body and b"instructions-marker" in body
        self.server.turn += 1
        turn = self.server.turn
        if turn <= 2:
            calls = [
                'tools.exec_command(' + json.dumps(dict(cmd='cat fixture.txt "$SILICON_HOME/marker"')) + ')',
                'tools.apply_patch(' + json.dumps(
                    "*** Begin Patch\n*** Add File: result.txt\n+patched\n*** End Patch\n"
                ) + ')',
            ]
            # A bare exec_command function call bypasses the code-mode host.
            item = dict(type="custom_tool_call", name="exec", call_id=f"call_{turn}",
                        input=f"text(await {calls[turn - 1]})")
        else:
            item = dict(type="message", id="msg_1", role="assistant",
                        content=[dict(type="output_text", text="Done")])
        response = dict(id=f"resp_{turn}")
        events = [
            dict(type="response.created", response=response),
            dict(type="response.output_item.done", item=item),
            dict(type="response.completed", response=response),
        ]
        data = "".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events).encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def call(proc, method, params, updates=None):
    request = dict(jsonrpc="2.0", id=1, method=method, params=params)
    proc.stdin.write(json.dumps(request) + "\n")
    proc.stdin.flush()
    for line in proc.stdout:
        data = json.loads(line)
        if data.get("method") == "session/update":
            if updates is not None:
                updates.append(data["params"]["update"])
            continue
        if "method" in data or "error" in data or data["id"] != 1:
            raise RuntimeError(data)
        return data["result"]
    raise RuntimeError(f"Unexpected EOF during {method}")


def check(plugin, home, url):
    workspace = home / "workspace"
    workspace.mkdir()
    account = home / "account"
    account.mkdir()
    (workspace / "fixture.txt").write_text("shell-ok\n")
    silicon = home / "silicon"
    silicon.mkdir()
    (silicon / "marker").write_text("silicon-home-ok\n")
    env = dict(HOME=str(home), SILICON_HOME=str(silicon), PATH="/usr/bin:/bin", SHELL="/bin/bash", OMNI_CODEX_AUTO_UPDATE="0")
    pipes = dict(cwd=workspace, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    with subprocess.Popen([plugin], env=env, **pipes) as proc:
        health = call(proc, "plugin/health", {})
        release = json.loads((plugin.parent / "codex-release.json").read_text())
        assert health["ready"] and health["harnessVersion"] == "codex-cli " + release["version"], health
        spec = call(proc, "session/prepare_spawn", dict(
            accountDir=str(account), accountId="test", sessionId="smoke", cwd=str(workspace),
            model="gpt-6.1-terra", permissionMode="allow_all",
            systemPrompt=dict(mode="append", text="instructions-marker"),
        ))
        assert "instructions-marker" not in str(spec["args"])
        proc.stdin.close()
        proc.wait(timeout=10)

    codex = Path(spec["env"]["OMNI_CODEX_BIN"])
    assert codex == Path(health["harnessPath"]) and home in codex.resolve().parents, codex
    args = ["-c", 'model_provider="local_test"', "-c", 'model_providers.local_test.name="test"',
            "-c", f'model_providers.local_test.base_url="{url}/v1"',
            "-c", 'model_providers.local_test.wire_api="responses"',
            "-c", "model_providers.local_test.supports_websockets=false"]
    wrapper = home / "local-provider"
    wrapper.write_text(f'#!/bin/sh\nexec {shlex.quote(str(codex))} "$@" {shlex.join(args)}\n')
    wrapper.chmod(0o700)
    env.update(spec["env"], OMNI_CODEX_BIN=str(wrapper))
    with subprocess.Popen([plugin], env=env, **pipes) as proc:
        seed = call(proc, "session/seed", dict(
            accountDir=str(account), omniSessionId="smoke", cwd=str(workspace),
            systemPrompt=dict(mode="append", text="instructions-marker"),
            model="gpt-6.1-terra", entries=[dict(seq=1, turn=1, role="user", text="history-marker")],
        ))
        assert seed["strategy"] == "native", seed
        proc.stdin.close()
        proc.wait(timeout=10)

    updates = []
    with subprocess.Popen([spec["command"], *spec["args"]], env=env,
                          start_new_session=True, **pipes) as proc:
        try:
            call(proc, "initialize", dict(protocolVersion=1, clientCapabilities={},
                                          clientInfo=dict(name="test", version="1")))
            sid = seed["native_session_id"]
            call(proc, "session/load", dict(sessionId=sid, cwd=str(workspace), mcpServers=[]))
            result = call(proc, "session/prompt", dict(sessionId=sid, prompt=[
                dict(type="text", text="Read fixture.txt and apply a patch to create result.txt.")
            ]), updates)
            assert result["stopReason"] == "end_turn", result
        finally:
            if proc.poll() is None:
                os.killpg(proc.pid, signal.SIGTERM)

    started = {u["toolCallId"]: u["kind"] for u in updates if u["sessionUpdate"] == "tool_call"}
    done = {started[u["toolCallId"]]: u["rawOutput"] for u in updates
            if u["sessionUpdate"] == "tool_call_update" and u["status"] == "completed"}
    assert {"execute", "edit"} <= done.keys(), updates
    assert done["execute"]["exitCode"] == 0 and "shell-ok" in done["execute"]["aggregatedOutput"], done
    assert "silicon-home-ok" in done["execute"]["aggregatedOutput"], done
    assert (workspace / "result.txt").read_text().strip() == "patched"
    print(f"{health['harnessVersion']} passed shell, SILICON_HOME, file read, patch and ACP event checks")


if __name__ == "__main__":
    signal.signal(signal.SIGALRM, lambda *_: sys.exit("Timed out testing Codex tools"))
    signal.alarm(90)
    with tempfile.TemporaryDirectory(dir=Path.home()) as root, \
            ThreadingHTTPServer(("127.0.0.1", 0), Responses) as server:
        server.turn = 0
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            # macOS temporary homes under /var and /tmp resolve under /private.
            check(Path(sys.argv[1]).resolve(), Path(root).resolve(), f"http://127.0.0.1:{server.server_port}")
            assert server.seeded, "Missing history or appended system prompt on resume"
        finally:
            server.shutdown()
