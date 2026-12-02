import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import test from "node:test";
import {
  OmniClient,
  parseLoopbackRedirectUri,
  startLocalOAuthCallbackListener,
} from "../dist/index.js";

function reserveFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function createFakeOmniClient(handler) {
  const client = Object.create(OmniClient.prototype);
  client.authSubmit = async (accountId, stepId, payload) =>
    handler({ accountId, stepId, payload });
  return client;
}

test("parseLoopbackRedirectUri accepts loopback HTTP and rejects non-loopback/HTTPS", () => {
  assert.deepEqual(parseLoopbackRedirectUri("http://localhost:52952/callback"), {
    host: "localhost",
    port: 52952,
    pathname: "/callback",
    origin: "http://localhost:52952",
  });
  assert.deepEqual(parseLoopbackRedirectUri("http://127.0.0.1:1455/auth/callback"), {
    host: "127.0.0.1",
    port: 1455,
    pathname: "/auth/callback",
    origin: "http://127.0.0.1:1455",
  });
  assert.equal(parseLoopbackRedirectUri("https://platform.claude.com/oauth/code/callback"), null);
  assert.equal(parseLoopbackRedirectUri("http://example.com:1455/callback"), null);
  assert.equal(parseLoopbackRedirectUri("http://localhost/callback"), null);
});

test("startLocalOAuthCallbackListener captures browser redirect and returns null on EADDRINUSE", async () => {
  const port = await reserveFreePort();
  const redirectUri = `http://localhost:${port}/callback`;

  const listener = await startLocalOAuthCallbackListener(redirectUri);
  assert.ok(listener, "expected local listener to bind free port");

  // Second listener on the same port should return null cleanly (EADDRINUSE -> local Omni case)
  const duplicate = await startLocalOAuthCallbackListener(redirectUri);
  assert.equal(duplicate, null);

  const res = await fetch(`http://127.0.0.1:${port}/callback?code=abc123&state=st456`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /Sign-in received/i);

  const captured = await listener.waitForCallback;
  assert.equal(captured.redirectUrl, `http://localhost:${port}/callback?code=abc123&state=st456`);
  assert.equal(captured.code, "abc123");
  assert.equal(captured.state, "st456");
});

test("completeOAuthStep proxies local callback to remote Omni when port is free", async () => {
  const port = await reserveFreePort();
  const submitted = [];
  const client = createFakeOmniClient(({ accountId, stepId, payload }) => {
    submitted.push({ accountId, stepId, payload });
    if (payload.redirectUrl) {
      return {
        kind: "done",
        status: "authenticated",
        identity: "alice@example.com",
        message: "Signed in to Claude",
      };
    }
    return step;
  });

  const step = {
    kind: "oauth",
    step_id: "claude:oauth:test-remote",
    title: "Sign in with Claude",
    authorize_url: `https://claude.com/cai/oauth/authorize?redirect_uri=${encodeURIComponent(`http://localhost:${port}/callback`)}&state=xyz`,
    callback: {
      mode: "local_redirect",
      redirect_uri: `http://localhost:${port}/callback`,
      poll_interval_ms: 5000,
      paste_prompt: "Paste redirect URL or code",
    },
  };

  let observedMode = null;
  const done = await client.completeOAuthStep("claude-work", step, {
    openUrl: async (_url, info) => {
      observedMode = info.mode;
      // Simulate user completing login in their local browser
      const resp = await fetch(`http://127.0.0.1:${port}/callback?code=remote-auth-code&state=xyz`);
      assert.equal(resp.status, 200);
    },
    timeoutMs: 10_000,
  });

  assert.equal(observedMode, "local_listener_proxy");
  assert.equal(done.kind, "done");
  assert.equal(done.status, "authenticated");
  assert.equal(done.identity, "alice@example.com");
  assert.ok(
    submitted.some(
      (s) =>
        s.stepId === "claude:oauth:test-remote" &&
        s.payload.redirectUrl === `http://localhost:${port}/callback?code=remote-auth-code&state=xyz`
    )
  );
});

test("completeOAuthStep falls back to direct polling when Omni is local (EADDRINUSE)", async () => {
  // Occupy a local port to simulate Omni's local plugin already listening
  const occupied = http.createServer((_req, res) => {
    res.writeHead(200);
    res.end("ok");
  });
  await new Promise((resolve) => occupied.listen(0, "127.0.0.1", resolve));
  const addr = occupied.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;

  let polls = 0;
  const step = {
    kind: "oauth",
    step_id: "codex:oauth:test-local",
    title: "Sign in with Codex",
    authorize_url: `https://auth.openai.com/oauth/authorize?redirect_uri=${encodeURIComponent(`http://127.0.0.1:${port}/auth/callback`)}`,
    callback: {
      mode: "local_redirect",
      redirect_uri: `http://127.0.0.1:${port}/auth/callback`,
      poll_interval_ms: 500,
    },
  };

  const client = createFakeOmniClient(({ payload }) => {
    if (payload.poll) {
      polls += 1;
      if (polls >= 1) {
        return { kind: "done", status: "authenticated", identity: "local-codex" };
      }
    }
    return step;
  });

  try {
    let observedMode = null;
    const done = await client.completeOAuthStep("codex-work", step, {
      openUrl: (_url, info) => {
        observedMode = info.mode;
      },
      timeoutMs: 10_000,
    });
    assert.equal(observedMode, "direct_local");
    assert.equal(done.status, "authenticated");
    assert.equal(done.identity, "local-codex");
  } finally {
    await new Promise((resolve) => occupied.close(() => resolve()));
  }
});

test("completeOAuthStep cancels remote session and closes local listener on AbortSignal", async () => {
  const port = await reserveFreePort();
  let cancelled = false;
  const step = {
    kind: "oauth",
    step_id: "claude:oauth:test-cancel",
    title: "Sign in with Claude",
    authorize_url: `https://claude.com/cai/oauth/authorize?redirect_uri=${encodeURIComponent(`http://localhost:${port}/callback`)}`,
    callback: {
      mode: "local_redirect",
      redirect_uri: `http://localhost:${port}/callback`,
      poll_interval_ms: 5000,
    },
  };

  const client = createFakeOmniClient(({ payload }) => {
    if (payload.cancel) cancelled = true;
    return step;
  });

  const ac = new AbortController();
  await assert.rejects(
    client.completeOAuthStep("claude-work", step, {
      openUrl: () => {
        setTimeout(() => ac.abort(), 50);
      },
      signal: ac.signal,
      timeoutMs: 10_000,
    }),
    /cancelled/i
  );
  assert.equal(cancelled, true);

  // Port should be released immediately after cancellation
  const rebind = await startLocalOAuthCallbackListener(`http://localhost:${port}/callback`);
  assert.ok(rebind, "expected port to be freed after cancellation");
  await rebind.close();
});
