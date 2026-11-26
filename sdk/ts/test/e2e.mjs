/**
 * Live end-to-end test for `@teamofsilicons/omni-acp` against the running Omni daemon.
 * Exercises: Unix Socket IPC, health, metrics, models, recommendAccount, createSession,
 * warmSession, streaming promptStream, forkSession, renameSession, and deleteSession cleanup.
 */

import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { OmniClient } from "../dist/index.js";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "omni-ts-sdk-"));
const createdSessions = [];

try {
  const t0 = performance.now();
  const client = await OmniClient.connectSocket();
  const connectMs = +(performance.now() - t0).toFixed(2);

  const health = await client.health();
  assert.equal(health.ok, true, "health.ok must be true");

  const metrics = await client.metrics();
  assert.ok(typeof metrics.uptimeSecs === "number", "metrics.uptimeSecs should be a number");

  const models = await client.listModels();
  assert.ok(models.length > 0, "expected at least one model");

  const rec = await client.recommendAccount();
  assert.ok(Array.isArray(rec.candidates), "recommendAccount should return candidates");

  // Pick a fast/free model for live E2E streaming verification
  const preferred =
    models.find((m) => m.spec === "oc/opencode/big-pickle") ??
    models.find((m) => m.spec.includes("haiku")) ??
    models[0];

  const { sessionId } = await client.createSession({
    cwd: tmpDir,
    title: "TS SDK E2E Test",
    model: preferred.spec,
    permissionMode: "allow_all",
  });
  createdSessions.push(sessionId);

  const warm = await client.warmSession(sessionId);
  assert.equal(warm.warmed, true, "expected warmSession to succeed");

  const promptStart = performance.now();
  let ttftMs = null;
  let chunks = 0;
  let fullText = "";
  const gen = client.promptStream(sessionId, "Reply with exactly: SDK_OK_42");
  while (true) {
    const step = await gen.next();
    if (step.done) {
      assert.equal(step.value.stopReason, "end_turn");
      break;
    }
    const u = step.value.update;
    if (u.sessionUpdate === "agent_message_chunk" && u.content?.text) {
      if (ttftMs === null) ttftMs = +(performance.now() - promptStart).toFixed(1);
      chunks += 1;
      fullText += u.content.text;
    }
  }
  const promptTotalMs = +(performance.now() - promptStart).toFixed(1);
  assert.ok(fullText.includes("SDK_OK_42"), `expected SDK_OK_42 in output, got: ${fullText}`);

  // Rename + Fork + Delete cleanup
  await client.renameSession(sessionId, "TS SDK Renamed");
  const forked = await client.forkSession({
    sessionId,
    title: "TS SDK Forked",
  });
  createdSessions.push(forked.sessionId);
  assert.notEqual(forked.sessionId, sessionId);

  for (const sid of createdSessions.splice(0)) {
    const del = await client.deleteSession(sid);
    assert.equal(del.ok, true);
  }

  client.close();
  console.log(
    JSON.stringify(
      {
        ok: true,
        connectMs,
        model: preferred.spec,
        warmDurationMs: warm.durationMs,
        ttftMs,
        promptTotalMs,
        chunks,
        recommended: rec.recommended?.accountId ?? null,
      },
      null,
      2
    )
  );
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
