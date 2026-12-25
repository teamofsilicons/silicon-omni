//! End-to-end integration tests exercising the complete Omni v2 stack with the real
//! out-of-process `omni-plugin-mock` binary:
//!
//! - Out-of-process plugin install & health check
//! - Multi-account creation & schema-driven auth wizard (API key + OAuth)
//! - Normalized usage limits across accounts
//! - Northbound ACP v1 server (`initialize`, `session/new`, `session/prompt`, `session/set_config_option`, `session/load`)
//! - Custom system prompt overwrite & default `allow_all` permission auto-approval
//! - Mid-conversation switching `acct-a -> acct-b -> acct-a` with Omni-owned block transform,
//!   native delta seeding, and re-attachment to `acct-a`'s original `native_session_id`
//! - Immediate mid-turn injection (cancel-and-resend preemption without waiting for slow turn)

use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use omni_core::acp_server::AcpConnection;
use omni_core::{OmniEngine, OmniPaths};
use omni_protocol::{AuthStatus, AuthStep, EventPayload, RpcMessage};
use serde_json::{Value, json};
use tokio::sync::mpsc;

fn mock_plugin_binary() -> PathBuf {
    // Workspace target/debug/omni-plugin-mock built alongside integration tests.
    let exe = std::env::current_exe().unwrap();
    let mut candidates = Vec::new();
    for ancestor in exe.ancestors().skip(1) {
        candidates.push(ancestor.join("omni-plugin-mock"));
        if ancestor.file_name().and_then(|n| n.to_str()) == Some("target") {
            candidates.push(ancestor.join("debug").join("omni-plugin-mock"));
            break;
        }
    }
    if let Ok(target_dir) = std::env::var("CARGO_TARGET_DIR") {
        candidates.push(PathBuf::from(target_dir).join("debug").join("omni-plugin-mock"));
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../target/debug/omni-plugin-mock"),
    );
    if let Some(bin) = candidates.iter().find(|p| p.is_file()) {
        return bin.clone();
    }
    panic!(
        "expected compiled mock plugin binary (checked {:?}); run `cargo build --bin omni-plugin-mock` first",
        candidates
    );
}

fn stage_mock_plugin_dir(root: &std::path::Path) -> PathBuf {
    let dir = root.join("mock-plugin-pkg");
    fs::create_dir_all(&dir).unwrap();
    let bin = mock_plugin_binary();
    let dest_bin = dir.join("omni-plugin-mock");
    fs::copy(&bin, &dest_bin).unwrap();
    let manifest = r#"
id = "mock"
name = "Mock ACP Harness"
version = "0.1.0"
protocol_version = 1
entrypoint = "./omni-plugin-mock"
isolation = "account_dir"

[capabilities]
multi_account = true
multi_auth_slots = false
system_prompt_override = true
mid_turn_steer = false
native_seed = true
custom_block_transform = true
limits = true
"#;
    fs::write(dir.join("plugin.toml"), manifest).unwrap();
    dir
}

async fn rpc_call(
    conn: &Arc<AcpConnection>,
    rx: &mut mpsc::UnboundedReceiver<String>,
    id: i64,
    method: &str,
    params: Value,
) -> (Value, Vec<Value>) {
    let req = json!({
        "jsonrpc": "2.0",
        "id": id,
        "method": method,
        "params": params,
    });
    conn.handle_line(req.to_string());

    let mut notifications = Vec::new();
    let result = tokio::time::timeout(Duration::from_secs(15), async {
        while let Some(line) = rx.recv().await {
            match RpcMessage::parse_line(&line).unwrap() {
                RpcMessage::Notification(n) => {
                    notifications.push(serde_json::to_value(n).unwrap());
                }
                RpcMessage::Response(r) if r.id == id.into() => {
                    if let Some(err) = r.error {
                        panic!("RPC `{method}` returned error: {err:?}");
                    }
                    return r.result.unwrap_or(Value::Null);
                }
                _ => {}
            }
        }
        panic!("ACP channel closed before response for `{method}`");
    })
    .await
    .expect("RPC call timed out");

    (result, notifications)
}

#[tokio::test]
async fn end_to_end_multi_account_switching_seeding_and_immediate_inject() {
    let tmp = tempfile::tempdir().unwrap();
    let engine = OmniEngine::open(OmniPaths::new(tmp.path().join("omni-home"))).unwrap();

    // 1. Install out-of-process mock plugin.
    let pkg_dir = stage_mock_plugin_dir(tmp.path());
    let installed = engine
        .install_plugin(pkg_dir.to_str().unwrap())
        .await
        .unwrap();
    assert_eq!(installed.manifest.id, "mock");
    assert!(installed.health.ready);

    // 2. Create two isolated accounts on the SAME plugin & authenticate each with a different flow.
    engine
        .create_account("acct-a".into(), "mock".into(), Some("Claude-like Account".into()))
        .unwrap();
    engine
        .create_account("acct-b".into(), "mock".into(), Some("Agy-like Account".into()))
        .unwrap();

    // Authenticate acct-a via FormStep (API key).
    let step = engine
        .auth_start("acct-a", "mock".into(), "api_key".into())
        .await
        .unwrap();
    let step_id = match step {
        AuthStep::Form { step_id, fields, .. } => {
            assert_eq!(fields[0].name, "api_key");
            step_id
        }
        other => panic!("expected Form step, got {other:?}"),
    };
    let done = engine
        .auth_submit("acct-a", step_id, json!({ "api_key": "sk-test-12345" }))
        .await
        .unwrap();
    assert!(matches!(
        done,
        AuthStep::Done {
            status: AuthStatus::Authenticated,
            ..
        }
    ));

    // Authenticate acct-b via OAuthStep (paste code).
    let step_b = engine
        .auth_start("acct-b", "mock".into(), "oauth".into())
        .await
        .unwrap();
    let step_b_id = match step_b {
        AuthStep::OAuth { step_id, .. } => step_id,
        other => panic!("expected OAuth step, got {other:?}"),
    };
    let done_b = engine
        .auth_submit("acct-b", step_b_id, json!({ "code": "oauth-code-99" }))
        .await
        .unwrap();
    assert!(matches!(
        done_b,
        AuthStep::Done {
            status: AuthStatus::Authenticated,
            ..
        }
    ));

    // Verify normalized limits across both accounts.
    let limits = engine.limits(None).await.unwrap();
    assert_eq!(limits.len(), 2);
    assert!(limits.iter().all(|l| l.authenticated && l.meters.len() == 2));

    // 3. Connect via Northbound ACP v1 server.
    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<String>();
    let conn = AcpConnection::new(Arc::clone(&engine), out_tx);

    let (init_res, _) = rpc_call(
        &conn,
        &mut out_rx,
        1,
        "initialize",
        json!({ "protocolVersion": 1, "clientCapabilities": {} }),
    )
    .await;
    assert_eq!(init_res["protocolVersion"], 1);
    assert_eq!(init_res["agentCapabilities"]["loadSession"], true);

    // Create session with custom system prompt (overwrite default) on acct-a/mock-smart.
    let (new_res, _) = rpc_call(
        &conn,
        &mut out_rx,
        2,
        "session/new",
        json!({
            "cwd": tmp.path().display().to_string(),
            "mcpServers": [],
            "systemPrompt": "Use reply tool for user output.",
            "_meta": { "omni": { "model": "acct-a/mock-smart" } }
        }),
    )
    .await;
    let session_id = new_res["sessionId"].as_str().unwrap().to_owned();

    // 4. Turn 1 on acct-a: triggers thought + tool_call + permission request (auto-approved!) + streaming text.
    let (t1_res, t1_notifs) = rpc_call(
        &conn,
        &mut out_rx,
        3,
        "session/prompt",
        json!({
            "sessionId": session_id,
            "prompt": [{ "type": "text", "text": "make the buttons red" }]
        }),
    )
    .await;
    assert_eq!(t1_res["stopReason"], "end_turn");
    assert!(
        t1_notifs.iter().any(|n| n["params"]["update"]["sessionUpdate"] == "tool_call"),
        "expected streamed tool_call update"
    );
    assert!(
        t1_notifs
            .iter()
            .any(|n| n["params"]["update"]["sessionUpdate"] == "agent_message_chunk"),
        "expected streamed text chunk"
    );

    let meta_after_t1 = engine.load_session(&session_id).await.unwrap().meta_snapshot().await;
    let acct_a_native_id = meta_after_t1.bindings["acct-a"].native_session_id.clone();
    assert!(!acct_a_native_id.is_empty());

    // 5. Switch model mid-conversation to acct-b/mock-fast.
    let _ = rpc_call(
        &conn,
        &mut out_rx,
        4,
        "session/set_config_option",
        json!({
            "sessionId": session_id,
            "configId": "model",
            "value": "acct-b/mock-fast"
        }),
    )
    .await;

    let (t2_res, t2_notifs) = rpc_call(
        &conn,
        &mut out_rx,
        5,
        "session/prompt",
        json!({
            "sessionId": session_id,
            "prompt": [{ "type": "text", "text": "which all buttons were they?" }]
        }),
    )
    .await;
    assert_eq!(t2_res["stopReason"], "end_turn");
    let t2_text: String = t2_notifs
        .iter()
        .filter_map(|n| {
            let u = &n["params"]["update"];
            (u["sessionUpdate"] == "agent_message_chunk")
                .then(|| u["content"]["text"].as_str())
                .flatten()
        })
        .collect();
    assert!(
        t2_text.contains("mockNativeTool") && t2_text.contains("PrimaryButton"),
        "acct-b should have received Omni-transformed + natively seeded history from acct-a; got: {t2_text}"
    );
    assert!(
        t2_text.contains("sp=Use reply tool for user output."),
        "custom system prompt should carry across provider switch; got: {t2_text}"
    );

    // 6. Switch BACK to acct-a/mock-smart -> MUST re-attach to acct-a's existing native_session_id
    //    and delta-seed only what happened on acct-b!
    let _ = rpc_call(
        &conn,
        &mut out_rx,
        6,
        "session/set_config_option",
        json!({
            "sessionId": session_id,
            "configId": "model",
            "value": "acct-a/mock-smart"
        }),
    )
    .await;
    let (t3_res, t3_notifs) = rpc_call(
        &conn,
        &mut out_rx,
        7,
        "session/prompt",
        json!({
            "sessionId": session_id,
            "prompt": [{ "type": "text", "text": "confirm we are back on acct-a" }]
        }),
    )
    .await;
    assert_eq!(t3_res["stopReason"], "end_turn");
    let t3_text: String = t3_notifs
        .iter()
        .filter_map(|n| {
            let u = &n["params"]["update"];
            (u["sessionUpdate"] == "agent_message_chunk")
                .then(|| u["content"]["text"].as_str())
                .flatten()
        })
        .collect();
    assert!(
        t3_text.contains(&format!("ns={acct_a_native_id}")),
        "expected re-attachment to original acct-a native session `{acct_a_native_id}`; got: {t3_text}"
    );
    assert!(
        t3_text.contains("which all buttons were they?"),
        "acct-a should have received delta seed from acct-b; got: {t3_text}"
    );

    // 7. Immediate mid-turn injection: fire a slow turn and immediately send a second prompt!
    conn.handle_line(
        json!({
            "jsonrpc": "2.0",
            "id": 8,
            "method": "session/prompt",
            "params": {
                "sessionId": session_id,
                "prompt": [{ "type": "text", "text": "do a slow task" }]
            }
        })
        .to_string(),
    );
    tokio::time::sleep(Duration::from_millis(250)).await;
    conn.handle_line(
        json!({
            "jsonrpc": "2.0",
            "id": 9,
            "method": "session/prompt",
            "params": {
                "sessionId": session_id,
                "prompt": [{ "type": "text", "text": "urgent immediate message" }]
            }
        })
        .to_string(),
    );

    let mut resp8: Option<Value> = None;
    let mut resp9: Option<Value> = None;
    tokio::time::timeout(Duration::from_secs(10), async {
        while resp8.is_none() || resp9.is_none() {
            let line = out_rx.recv().await.unwrap();
            if let Ok(RpcMessage::Response(r)) = RpcMessage::parse_line(&line) {
                if r.id == 8.into() {
                    resp8 = r.result;
                } else if r.id == 9.into() {
                    resp9 = r.result;
                }
            }
        }
    })
    .await
    .expect("mid-turn inject + preemption should finish well under 3s slow timer");

    assert_eq!(resp8.as_ref().unwrap()["stopReason"], "cancelled");
    assert_eq!(
        resp8.as_ref().unwrap()["_meta"]["omni"]["reason"],
        "preempted_by_inject"
    );
    assert_eq!(resp9.as_ref().unwrap()["stopReason"], "end_turn");

    // 8. Verify canonical session log and traces.
    let events = engine.read_session_events(&session_id, None).unwrap();
    assert!(events.iter().any(|e| matches!(e.payload, EventPayload::ToolCall { .. })));
    assert!(events.iter().any(|e| matches!(e.payload, EventPayload::ToolResult { .. })));
    let traces = engine.traces.list(Some(&session_id), 50);
    assert!(traces.len() >= 4, "expected recorded turn traces");

    // 9. Verify session/load replays canonical superset history on a fresh ACP connection.
    let (out_tx2, mut out_rx2) = mpsc::unbounded_channel::<String>();
    let conn2 = AcpConnection::new(Arc::clone(&engine), out_tx2);
    let (_, replay_notifs) = rpc_call(
        &conn2,
        &mut out_rx2,
        1,
        "session/load",
        json!({
            "sessionId": session_id,
            "cwd": tmp.path().display().to_string(),
            "mcpServers": []
        }),
    )
    .await;
    assert!(
        replay_notifs.len() >= 6,
        "expected session/load to replay canonical history updates, got {}",
        replay_notifs.len()
    );

    engine.shutdown().await;
}

#[tokio::test]
async fn large_system_prompt_travels_over_acp_and_file_without_arg_max_failure() {
    let tmp = tempfile::tempdir().unwrap();
    let engine = OmniEngine::open(OmniPaths::new(tmp.path().join("omni-home"))).unwrap();
    let pkg_dir = stage_mock_plugin_dir(tmp.path());
    engine.install_plugin(pkg_dir.to_str().unwrap()).await.unwrap();
    engine
        .create_account("acct-big".into(), "mock".into(), None)
        .unwrap();

    // 300 KB system prompt — exceeds macOS ARG_MAX (256 KB) if passed via CLI argv!
    let huge_prompt = format!("PREFIX-{}SUFFIX", "x".repeat(300 * 1024));

    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<String>();
    let conn = AcpConnection::new(Arc::clone(&engine), out_tx);
    let _ = rpc_call(
        &conn,
        &mut out_rx,
        1,
        "initialize",
        json!({ "protocolVersion": 1, "clientCapabilities": {} }),
    )
    .await;
    let (new_res, _) = rpc_call(
        &conn,
        &mut out_rx,
        2,
        "session/new",
        json!({
            "cwd": tmp.path().display().to_string(),
            "mcpServers": [],
            "systemPrompt": huge_prompt,
            "_meta": { "omni": { "model": "acct-big/mock-smart" } }
        }),
    )
    .await;
    let sid = new_res["sessionId"].as_str().unwrap().to_owned();
    let (res, notifs) = rpc_call(
        &conn,
        &mut out_rx,
        3,
        "session/prompt",
        json!({
            "sessionId": sid,
            "prompt": [{ "type": "text", "text": "ping" }]
        }),
    )
    .await;
    assert_eq!(res["stopReason"], "end_turn");
    let text: String = notifs
        .iter()
        .filter_map(|n| {
            let u = &n["params"]["update"];
            (u["sessionUpdate"] == "agent_message_chunk")
                .then(|| u["content"]["text"].as_str())
                .flatten()
        })
        .collect();
    assert!(text.contains("sp=PREFIX-") && text.contains("SUFFIX"));
    engine.shutdown().await;
}

#[tokio::test]
async fn permission_forwarding_fork_delete_failover_and_prewarm() {
    let tmp = tempfile::tempdir().unwrap();
    let engine = OmniEngine::open(OmniPaths::new(tmp.path().join("omni-home"))).unwrap();
    let pkg_dir = stage_mock_plugin_dir(tmp.path());
    engine.install_plugin(pkg_dir.to_str().unwrap()).await.unwrap();
    engine
        .create_account("acct-primary".into(), "mock".into(), Some("Primary".into()))
        .unwrap();
    engine
        .create_account("acct-backup".into(), "mock".into(), Some("Backup".into()))
        .unwrap();

    // Authenticate both accounts so recommend_account ranks them.
    for (aid, quota) in [("acct-primary", 85), ("acct-backup", 10)] {
        let step = engine
            .auth_start(aid, "mock".into(), "api_key".into())
            .await
            .unwrap();
        let step_id = match step {
            AuthStep::Form { step_id, .. } => step_id,
            _ => panic!("expected form"),
        };
        engine
            .auth_submit(aid, step_id, json!({ "api_key": "sk-ok-123456" }))
            .await
            .unwrap();
        engine
            .run_plugin_action("mock", "set_quota".into(), Some(aid), json!({ "used_percent": quota }))
            .await
            .unwrap();
    }

    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<String>();
    let conn = AcpConnection::new(Arc::clone(&engine), out_tx);
    let _ = rpc_call(
        &conn,
        &mut out_rx,
        1,
        "initialize",
        json!({ "protocolVersion": 1, "clientCapabilities": {} }),
    )
    .await;

    // 1. Account recommendation should prefer `acct-backup` (90% free) over `acct-primary` (15% free).
    let (rec, _) = rpc_call(
        &conn,
        &mut out_rx,
        2,
        "_omni/accounts/recommend",
        json!({ "force": true }),
    )
    .await;
    assert_eq!(rec["recommended"]["accountId"], "acct-backup");

    // 2. Bidirectional PermissionMode::Forward round-trip!
    let (new_res, _) = rpc_call(
        &conn,
        &mut out_rx,
        3,
        "session/new",
        json!({
            "cwd": tmp.path().display().to_string(),
            "mcpServers": [],
            "_meta": {
                "omni": {
                    "title": "Supervised Session",
                    "model": "acct-primary/mock-smart",
                    "permissionMode": "forward",
                    "fallbackTargets": ["acct-backup/mock-fast"]
                }
            }
        }),
    )
    .await;
    let sid = new_res["sessionId"].as_str().unwrap().to_owned();

    // Pre-warm the session harness and verify warmHarnesses >= 1 in _omni/metrics.
    let (warm_res, _) = rpc_call(&conn, &mut out_rx, 4, "_omni/sessions/warm", json!({ "sessionId": sid })).await;
    assert_eq!(warm_res["warmed"], true);
    let (metrics, _) = rpc_call(&conn, &mut out_rx, 5, "_omni/metrics", json!({})).await;
    assert!(metrics["warmHarnesses"].as_u64().unwrap_or(0) >= 1);

    // Trigger a tool call while in `forward` mode and answer Omni's northbound `session/request_permission`!
    conn.handle_line(
        json!({
            "jsonrpc": "2.0",
            "id": 6,
            "method": "session/prompt",
            "params": {
                "sessionId": sid,
                "prompt": [{ "type": "text", "text": "use tool to edit button" }]
            }
        })
        .to_string(),
    );

    let mut saw_perm_request = false;
    let mut prompt_resp: Option<Value> = None;
    tokio::time::timeout(Duration::from_secs(15), async {
        while prompt_resp.is_none() {
            let line = out_rx.recv().await.unwrap();
            match RpcMessage::parse_line(&line).unwrap() {
                RpcMessage::Request(srv_req)
                    if srv_req.method == "session/request_permission" =>
                {
                    saw_perm_request = true;
                    let params = srv_req.params.unwrap();
                    assert_eq!(params["sessionId"], sid);
                    let opt_id = params["options"][0]["optionId"].as_str().unwrap().to_owned();
                    conn.handle_line(
                        json!({
                            "jsonrpc": "2.0",
                            "id": srv_req.id,
                            "result": { "outcome": { "outcome": "selected", "optionId": opt_id } }
                        })
                        .to_string(),
                    );
                }
                RpcMessage::Response(r) if r.id == 6.into() => {
                    prompt_resp = Some(r.result.unwrap());
                }
                _ => {}
            }
        }
    })
    .await
    .expect("forwarded permission prompt should complete once approved");
    assert!(saw_perm_request, "expected Omni to forward session/request_permission to client");
    assert_eq!(prompt_resp.unwrap()["stopReason"], "end_turn");

    // 3. Automatic failover: switch primary to `acct-primary/mock-fail-429`; fallback `acct-backup/mock-fast` succeeds!
    let _ = rpc_call(
        &conn,
        &mut out_rx,
        7,
        "session/set_config_option",
        json!({ "sessionId": sid, "configId": "model", "value": "acct-primary/mock-fail-429" }),
    )
    .await;
    let (fo_res, _) = rpc_call(
        &conn,
        &mut out_rx,
        8,
        "session/prompt",
        json!({
            "sessionId": sid,
            "prompt": [{ "type": "text", "text": "hello after 429 failover" }]
        }),
    )
    .await;
    assert_eq!(fo_res["stopReason"], "end_turn");
    assert_eq!(fo_res["_meta"]["omni"]["failover"]["to"], "acct-backup/mock-fast");

    // 4. Fork session onto acct-primary/mock-smart and verify history carries over independently.
    let (fork_res, _) = rpc_call(
        &conn,
        &mut out_rx,
        9,
        "_omni/sessions/fork",
        json!({
            "sessionId": sid,
            "model": "acct-primary/mock-smart",
            "title": "Forked Branch"
        }),
    )
    .await;
    let forked_id = fork_res["sessionId"].as_str().unwrap().to_owned();
    assert_ne!(forked_id, sid);
    assert_eq!(fork_res["meta"]["title"], "Forked Branch");

    let (fork_turn, fork_notifs) = rpc_call(
        &conn,
        &mut out_rx,
        10,
        "session/prompt",
        json!({
            "sessionId": forked_id,
            "prompt": [{ "type": "text", "text": "check forked history" }]
        }),
    )
    .await;
    assert_eq!(fork_turn["stopReason"], "end_turn");
    let fork_text: String = fork_notifs
        .iter()
        .filter_map(|n| {
            let u = &n["params"]["update"];
            (u["sessionUpdate"] == "agent_message_chunk")
                .then(|| u["content"]["text"].as_str())
                .flatten()
        })
        .collect();
    assert!(
        fork_text.contains("hello after 429 failover"),
        "forked session should seed parent history; got: {fork_text}"
    );

    // 5. Delete both sessions and verify warm harnesses & disk state are cleaned up.
    let _ = rpc_call(&conn, &mut out_rx, 11, "_omni/sessions/delete", json!({ "sessionId": sid })).await;
    let _ = rpc_call(&conn, &mut out_rx, 12, "_omni/sessions/delete", json!({ "sessionId": forked_id })).await;
    let (list_after, _) = rpc_call(&conn, &mut out_rx, 13, "_omni/sessions/list", json!({})).await;
    assert_eq!(list_after.as_array().unwrap().len(), 0);
    let (metrics_after, _) = rpc_call(&conn, &mut out_rx, 14, "_omni/metrics", json!({})).await;
    assert_eq!(metrics_after["warmHarnesses"], 0);

    engine.shutdown().await;
}

#[tokio::test]
async fn custom_session_id_and_live_rename_preserves_native_bindings() {
    let tmp = tempfile::tempdir().unwrap();
    let engine = OmniEngine::open(OmniPaths::new(tmp.path().join("omni-home"))).unwrap();
    let pkg_dir = stage_mock_plugin_dir(tmp.path());
    engine.install_plugin(pkg_dir.to_str().unwrap()).await.unwrap();
    engine
        .create_account("acct-a".into(), "mock".into(), Some("Mock A".into()))
        .unwrap();

    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<String>();
    let conn = AcpConnection::new(Arc::clone(&engine), out_tx);
    let _ = rpc_call(
        &conn,
        &mut out_rx,
        1,
        "initialize",
        json!({ "protocolVersion": 1, "clientCapabilities": {} }),
    )
    .await;

    // 1. Create a session with a custom username ID (`alice`).
    let (new_res, _) = rpc_call(
        &conn,
        &mut out_rx,
        2,
        "session/new",
        json!({
            "cwd": tmp.path().display().to_string(),
            "mcpServers": [],
            "_meta": {
                "omni": {
                    "sessionId": "alice",
                    "model": "acct-a/mock-smart"
                }
            }
        }),
    )
    .await;
    assert_eq!(new_res["sessionId"], "alice");

    // Duplicate custom session ID must be rejected cleanly without overwriting.
    conn.handle_line(
        json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "session/new",
            "params": {
                "cwd": tmp.path().display().to_string(),
                "mcpServers": [],
                "_meta": { "omni": { "sessionId": "alice", "model": "acct-a/mock-smart" } }
            }
        })
        .to_string(),
    );
    let dup_line = tokio::time::timeout(Duration::from_secs(5), out_rx.recv())
        .await
        .unwrap()
        .unwrap();
    let dup_json: Value = serde_json::from_str(&dup_line).unwrap();
    assert!(
        dup_json.get("error").is_some(),
        "expected error on duplicate sessionId, got: {dup_json}"
    );

    // 2. Run a turn on `alice` to bind a native harness session and warm it.
    let (t1, _) = rpc_call(
        &conn,
        &mut out_rx,
        4,
        "session/prompt",
        json!({
            "sessionId": "alice",
            "prompt": [{ "type": "text", "text": "remember secret-42" }]
        }),
    )
    .await;
    assert_eq!(t1["stopReason"], "end_turn");

    let (insp1, _) = rpc_call(
        &conn,
        &mut out_rx,
        5,
        "_omni/sessions/inspect",
        json!({ "sessionId": "alice" }),
    )
    .await;
    let native_id_before = insp1["meta"]["bindings"]["acct-a"]["nativeSessionId"]
        .as_str()
        .expect("acct-a binding should exist")
        .to_owned();

    // 3. Rename `alice` -> `alice-archive-2026-11-25` while warm harness is alive.
    let (ren_res, _) = rpc_call(
        &conn,
        &mut out_rx,
        6,
        "_omni/sessions/rename",
        json!({
            "sessionId": "alice",
            "newSessionId": "alice-archive-2026-11-25"
        }),
    )
    .await;
    assert_eq!(ren_res["sessionId"], "alice-archive-2026-11-25");
    assert_eq!(ren_res["previousSessionId"], "alice");
    assert_eq!(
        ren_res["meta"]["bindings"]["acct-a"]["nativeSessionId"],
        native_id_before
    );

    // 4. Send a follow-up prompt to `alice-archive-2026-11-25` and confirm:
    //    - Streaming `session/update` notifications carry the NEW session ID
    //    - The exact same native binding & warm harness are reused seamlessly
    let (t2, t2_notifs) = rpc_call(
        &conn,
        &mut out_rx,
        7,
        "session/prompt",
        json!({
            "sessionId": "alice-archive-2026-11-25",
            "prompt": [{ "type": "text", "text": "still mapped?" }]
        }),
    )
    .await;
    assert_eq!(t2["stopReason"], "end_turn");
    assert!(
        !t2_notifs.is_empty()
            && t2_notifs
                .iter()
                .all(|n| n["params"]["sessionId"] == "alice-archive-2026-11-25"),
        "all live stream updates after rename must carry new sessionId: {t2_notifs:?}"
    );
    let (insp2, _) = rpc_call(
        &conn,
        &mut out_rx,
        8,
        "_omni/sessions/inspect",
        json!({ "sessionId": "alice-archive-2026-11-25" }),
    )
    .await;
    assert_eq!(
        insp2["meta"]["bindings"]["acct-a"]["nativeSessionId"],
        native_id_before
    );

    // 5. Creating a brand-new `alice` session now succeeds cleanly with empty history!
    let (fresh_alice, _) = rpc_call(
        &conn,
        &mut out_rx,
        9,
        "session/new",
        json!({
            "cwd": tmp.path().display().to_string(),
            "mcpServers": [],
            "_meta": {
                "omni": {
                    "sessionId": "alice",
                    "model": "acct-a/mock-smart"
                }
            }
        }),
    )
    .await;
    assert_eq!(fresh_alice["sessionId"], "alice");
    let (list, _) = rpc_call(&conn, &mut out_rx, 10, "_omni/sessions/list", json!({})).await;
    assert_eq!(list.as_array().unwrap().len(), 2);

    engine.shutdown().await;
}

#[tokio::test]
async fn detached_turn_sleep_wake_ping_and_provider_ttl_cache() {
    use omni_core::acp_server::serve_acp_stream;
    use omni_core::engine::PowerState;
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

    let tmp = tempfile::tempdir().unwrap();
    // Short 1s idle sleep timeout so we can test auto-sleep deterministically.
    let engine = OmniEngine::open_with_sleep_timeout(
        OmniPaths::new(tmp.path().join("omni-home")),
        Duration::from_secs(1),
    )
    .unwrap();
    let pkg_dir = stage_mock_plugin_dir(tmp.path());
    engine.install_plugin(pkg_dir.to_str().unwrap()).await.unwrap();
    engine
        .create_account("acct-ttl".into(), "mock".into(), Some("TTL Mock".into()))
        .unwrap();

    // Authenticate account and configure a 2-second provider-declared cache TTL.
    let step = engine
        .auth_start("acct-ttl", "mock".into(), "api_key".into())
        .await
        .unwrap();
    let step_id = match step {
        AuthStep::Form { step_id, .. } => step_id,
        _ => panic!("expected form"),
    };
    engine
        .auth_submit("acct-ttl", step_id, json!({ "api_key": "sk-ttl-ok" }))
        .await
        .unwrap();
    let acct_dir = engine.registry.account_dir("acct-ttl");
    std::fs::write(acct_dir.join("mock_cache_ttl"), "2").unwrap();
    std::fs::write(acct_dir.join("mock_quota_5h"), "25").unwrap();

    // 1. Provider-declared lazy TTL cache + `force: true` fresh query + expiry!
    let r1 = engine.limits_cached(Some("acct-ttl"), false).await.unwrap();
    assert_eq!(r1.len(), 1);
    assert!(!r1[0].from_cache);
    assert_eq!(r1[0].cache_ttl_secs, Some(2));
    assert!((r1[0].meters[0].used_ratio.unwrap() - 0.25).abs() < 0.01);

    // Change underlying quota on disk; within 2s TTL, normal read must serve valid cache (zero RPC).
    std::fs::write(acct_dir.join("mock_quota_5h"), "80").unwrap();
    let r2 = engine.limits_cached(Some("acct-ttl"), false).await.unwrap();
    assert!(r2[0].from_cache, "expected cached reading while within TTL");
    assert!((r2[0].meters[0].used_ratio.unwrap() - 0.25).abs() < 0.01);

    // Explicit fresh query (`force: true`) must bypass cache immediately.
    let r3 = engine.limits_cached(Some("acct-ttl"), true).await.unwrap();
    assert!(!r3[0].from_cache, "force=true must query provider freshly");
    assert!((r3[0].meters[0].used_ratio.unwrap() - 0.80).abs() < 0.01);

    // Update again and wait past the 2s TTL; next normal read knows cache expired and refreshes!
    std::fs::write(acct_dir.join("mock_quota_5h"), "55").unwrap();
    tokio::time::sleep(Duration::from_millis(2200)).await;
    let r4 = engine.limits_cached(Some("acct-ttl"), false).await.unwrap();
    assert!(!r4[0].from_cache, "expired cache entry should fetch freshly on demand");
    assert!((r4[0].meters[0].used_ratio.unwrap() - 0.55).abs() < 0.01);

    // 2. Verify active plugin ping-pong works while Omni is active.
    let (alive, evicted) = engine.plugins.ping_warm_processes().await;
    assert!(alive >= 1, "expected at least 1 warm mock plugin helper responding to ping");
    assert_eq!(evicted, 0);

    // 3. Detached turn completion across abrupt client disconnect over `serve_acp_stream`!
    let (client_io, server_io) = tokio::io::duplex(64 * 1024);
    let eng_srv = Arc::clone(&engine);
    let srv_handle = tokio::spawn(async move {
        let (r, w) = tokio::io::split(server_io);
        serve_acp_stream(eng_srv, BufReader::new(r), w).await
    });

    let (cli_r, mut cli_w) = tokio::io::split(client_io);
    let mut cli_lines = BufReader::new(cli_r).lines();

    // Initialize + create session + fire a 3-second "slow" prompt.
    cli_w
        .write_all(
            format!(
                "{}\n",
                json!({
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "initialize",
                    "params": { "protocolVersion": 1, "clientCapabilities": {} }
                })
            )
            .as_bytes(),
        )
        .await
        .unwrap();
    let _ = cli_lines.next_line().await.unwrap();
    assert_eq!(engine.connected_clients(), 1);

    cli_w
        .write_all(
            format!(
                "{}\n",
                json!({
                    "jsonrpc": "2.0",
                    "id": 2,
                    "method": "session/new",
                    "params": {
                        "cwd": tmp.path().display().to_string(),
                        "mcpServers": [],
                        "_meta": { "omni": { "sessionId": "detach-test", "model": "acct-ttl/mock-smart" } }
                    }
                })
            )
            .as_bytes(),
        )
        .await
        .unwrap();
    let _ = cli_lines.next_line().await.unwrap();

    cli_w
        .write_all(
            format!(
                "{}\n",
                json!({
                    "jsonrpc": "2.0",
                    "id": 3,
                    "method": "session/prompt",
                    "params": {
                        "sessionId": "detach-test",
                        "prompt": [{ "type": "text", "text": "slow detached work" }]
                    }
                })
            )
            .as_bytes(),
        )
        .await
        .unwrap();
    cli_w.flush().await.unwrap();

    // Wait until the first streaming chunk arrives (proving turn is actively running), then DISCONNECT client abruptly!
    let first_chunk = tokio::time::timeout(Duration::from_secs(5), cli_lines.next_line())
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    assert!(first_chunk.contains("session/update"));
    drop(cli_w);
    drop(cli_lines);

    // Server stream must exit immediately without waiting for the 3s turn, releasing client count to 0.
    tokio::time::timeout(Duration::from_secs(1), srv_handle)
        .await
        .expect("serve_acp_stream should tear down immediately on client disconnect")
        .unwrap()
        .unwrap();
    assert_eq!(engine.connected_clients(), 0);

    // Wait for detached turn to finish in the background (Omni must NOT sleep while turn is running!).
    let mut completed = false;
    for _ in 0..45 {
        let events = engine.read_session_events("detach-test", None).unwrap();
        if events
            .iter()
            .any(|e| matches!(e.payload, omni_protocol::EventPayload::TurnEnd { .. }))
        {
            completed = true;
            break;
        }
        assert_eq!(
            engine.power_state(),
            PowerState::Active,
            "Omni must remain active while detached turn is running"
        );
        tokio::time::sleep(Duration::from_millis(120)).await;
    }
    assert!(completed, "detached turn must finish and commit after client disconnect");

    // Immediately after completion, warm harness is still warm for quick reconnects.
    let m_warm = engine.metrics().await;
    assert!(
        m_warm["warmHarnesses"].as_u64().unwrap_or(0) >= 1,
        "harness should remain warm before idle sleep timeout"
    );

    // 4. Now with 0 clients & 0 busy turns, wait >1s for automatic Sleep Mode!
    let mut slept = false;
    for _ in 0..30 {
        if engine.power_state() == PowerState::Sleeping {
            slept = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(150)).await;
    }
    assert!(slept, "Omni daemon should enter Sleep mode after idle timeout");
    let m_sleep = engine.metrics().await;
    assert_eq!(m_sleep["powerState"], "sleeping");
    assert_eq!(m_sleep["warmHarnesses"], 0, "sleep mode must shut down all warm harnesses");
    assert_eq!(m_sleep["warmPlugins"], 0, "sleep mode must shut down all warm plugin helpers");

    // 5. Any new client connection wakes Omni immediately back to Active!
    let _guard = engine.register_client();
    assert_eq!(engine.power_state(), PowerState::Active);
    drop(_guard);

    engine.shutdown().await;
}

#[tokio::test]
async fn models_catalog_and_custom_model_spec_roundtrip_over_acp() {
    use omni_core::acp_server::serve_acp_stream;
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

    let tmp = tempfile::tempdir().unwrap();
    let engine = OmniEngine::open(OmniPaths::new(tmp.path().join("omni-home"))).unwrap();
    let pkg_dir = stage_mock_plugin_dir(tmp.path());
    engine.install_plugin(pkg_dir.to_str().unwrap()).await.unwrap();
    engine
        .create_account("acct-custom".into(), "mock".into(), Some("Mock Acct".into()))
        .unwrap();
    let step = engine
        .auth_start("acct-custom", "mock".into(), "api_key".into())
        .await
        .unwrap();
    let step_id = match step {
        AuthStep::Form { step_id, .. } => step_id,
        _ => panic!("expected form"),
    };
    engine
        .auth_submit("acct-custom", step_id, json!({ "api_key": "sk-custom" }))
        .await
        .unwrap();

    let (client_io, server_io) = tokio::io::duplex(64 * 1024);
    let eng_srv = Arc::clone(&engine);
    let srv_handle = tokio::spawn(async move {
        let (r, w) = tokio::io::split(server_io);
        serve_acp_stream(eng_srv, BufReader::new(r), w).await
    });

    let (cli_r, mut cli_w) = tokio::io::split(client_io);
    let mut cli_lines = BufReader::new(cli_r).lines();

    async fn rpc(
        w: &mut tokio::io::WriteHalf<tokio::io::DuplexStream>,
        lines: &mut tokio::io::Lines<BufReader<tokio::io::ReadHalf<tokio::io::DuplexStream>>>,
        id: i64,
        method: &str,
        params: Value,
    ) -> Value {
        let frame = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        w.write_all(format!("{frame}\n").as_bytes()).await.unwrap();
        w.flush().await.unwrap();
        loop {
            let line = lines.next_line().await.unwrap().unwrap();
            let val: Value = serde_json::from_str(&line).unwrap();
            if val.get("id").and_then(Value::as_i64) == Some(id) {
                assert!(val.get("error").is_none(), "rpc error for {method}: {val}");
                return val["result"].clone();
            }
        }
    }

    let init = rpc(
        &mut cli_w,
        &mut cli_lines,
        1,
        "initialize",
        json!({ "protocolVersion": 1, "clientCapabilities": {} }),
    )
    .await;
    assert_eq!(init["agentCapabilities"]["_meta"]["omni"]["customModels"], true);

    let catalog = rpc(&mut cli_w, &mut cli_lines, 2, "_omni/models/catalog", json!({})).await;
    let models = catalog["models"].as_array().unwrap();
    let providers = catalog["providers"].as_array().unwrap();
    assert!(!models.is_empty());
    assert_eq!(providers.len(), 1);
    assert_eq!(providers[0]["accountId"], "acct-custom");
    assert_eq!(providers[0]["allowsCustomModels"], false);

    // Create a session with an unlisted custom / private OpenRouter-style model ID.
    let custom_spec = "acct-custom/openrouter/acme-private/secret-v1:nitro";
    let created = rpc(
        &mut cli_w,
        &mut cli_lines,
        3,
        "session/new",
        json!({
            "cwd": tmp.path().display().to_string(),
            "mcpServers": [],
            "_meta": { "omni": { "sessionId": "custom-model-sess", "model": custom_spec } }
        }),
    )
    .await;
    assert_eq!(created["sessionId"], "custom-model-sess");
    let model_opt = created["configOptions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|o| o["id"] == "model")
        .unwrap();
    assert_eq!(model_opt["currentValue"], custom_spec);
    assert!(
        model_opt["options"]
            .as_array()
            .unwrap()
            .iter()
            .any(|o| o["value"] == custom_spec),
        "active custom model should be surfaced in ACP configOptions"
    );

    drop(cli_w);
    drop(cli_lines);
    let _ = srv_handle.await;
    engine.shutdown().await;
}


#[tokio::test]
async fn canonical_routing_tiers_round_robin_replacements_categories_and_restart_failover() {
    let tmp = tempfile::tempdir().unwrap();
    let engine = OmniEngine::open(OmniPaths::new(tmp.path().join("omni-home"))).unwrap();

    let pkg_dir = stage_mock_plugin_dir(tmp.path());
    engine.install_plugin(pkg_dir.to_str().unwrap()).await.unwrap();

    // Create 3 accounts on the mock plugin: two 20x tier accounts + one 1x tier account.
    for (id, label) in [
        ("acct-20x-a", "Max 20x A"),
        ("acct-20x-b", "Max 20x B"),
        ("acct-1x", "Pro 1x"),
    ] {
        engine
            .create_account(id.into(), "mock".into(), Some(label.into()))
            .unwrap();
        let step = engine
            .auth_start(id, "primary".into(), "api_key".into())
            .await
            .unwrap();
        let AuthStep::Form { step_id, .. } = step else {
            panic!("expected form");
        };
        engine
            .auth_submit(id, step_id, json!({ "api_key": format!("sk-{id}") }))
            .await
            .unwrap();
    }

    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<String>();
    let conn = AcpConnection::new(Arc::clone(&engine), out_tx);

    let (init_res, _) = rpc_call(&conn, &mut out_rx, 1, "initialize", json!({ "protocolVersion": 1 })).await;
    assert_eq!(init_res["agentCapabilities"]["_meta"]["omni"]["canonicalRouting"], true);
    assert_eq!(init_res["agentCapabilities"]["_meta"]["omni"]["workCategories"], true);
    assert_eq!(init_res["agentCapabilities"]["_meta"]["omni"]["replacementRules"], true);

    // 1. Configure account tier overrides (two 20x accounts, one 1x account),
    //    a replacement rule (`claude/opus/>4.5/x/y -> mock/smart/latest/x/y`),
    //    and customize the `design` work category to use mock models.
    let (mut routing_cfg, _) = rpc_call(&conn, &mut out_rx, 2, "_omni/routing/get", json!({})).await;
    routing_cfg["accountTierOverrides"] = json!({
        "acct-20x-a": "20x",
        "acct-20x-b": "20x",
        "acct-1x": "1x"
    });
    routing_cfg["replacements"] = json!([
        {
            "id": "opus-to-mock",
            "from": "claude/opus/>4.5/x/y",
            "to": "mock/smart/latest/x/y",
            "enabled": true,
            "note": "Redirect Opus >4.5 to mock smart"
        }
    ]);
    routing_cfg["categories"]["design"]["models"] = json!([
        "claude/opus/5.5/high/fast",
        "mock/fast/latest/medium"
    ]);

    let (updated_cfg, _) = rpc_call(
        &conn,
        &mut out_rx,
        3,
        "_omni/routing/update",
        json!({ "config": routing_cfg }),
    )
    .await;
    assert_eq!(updated_cfg["replacements"].as_array().unwrap().len(), 1);

    // 2. Test `_omni/routing/resolve` with space syntax + replacement rule + tier ranking (20x before 1x).
    let (resolved, _) = rpc_call(
        &conn,
        &mut out_rx,
        4,
        "_omni/routing/resolve",
        json!({ "query": "claude opus 5.5 high fast" }),
    )
    .await;
    assert_eq!(resolved["matched"], true);
    assert_eq!(resolved["selected"]["model"], "mock-smart");
    assert_eq!(resolved["selected"]["effort"], "high");
    assert_eq!(resolved["selected"]["fastMode"], true);
    assert_eq!(resolved["selected"]["tier"], "20x");
    assert!(
        resolved["selected"]["rewrittenBy"]
            .as_str()
            .unwrap()
            .contains("claude/opus/>4.5/x/y")
    );
    // 1x account must come AFTER both 20x accounts.
    let cands = resolved["candidates"].as_array().unwrap();
    assert_eq!(cands.len(), 3);
    assert_eq!(cands[2]["accountId"], "acct-1x");

    // 3. Per-session round-robin across the two equal-tier 20x accounts using work category `design`.
    let (s1, _) = rpc_call(
        &conn,
        &mut out_rx,
        5,
        "session/new",
        json!({
            "cwd": tmp.path().display().to_string(),
            "mcpServers": [],
            "_meta": { "omni": { "model": "design" } }
        }),
    )
    .await;
    let (s2, _) = rpc_call(
        &conn,
        &mut out_rx,
        6,
        "session/new",
        json!({
            "cwd": tmp.path().display().to_string(),
            "mcpServers": [],
            "_meta": { "omni": { "model": "design" } }
        }),
    )
    .await;
    let first_acct = s1["_meta"]["omni"]["route"]["selected"]["accountId"]
        .as_str()
        .unwrap()
        .to_owned();
    let second_acct = s2["_meta"]["omni"]["route"]["selected"]["accountId"]
        .as_str()
        .unwrap()
        .to_owned();
    assert_ne!(
        first_acct, second_acct,
        "new sessions must round-robin across equal-tier 20x accounts"
    );
    assert!(matches!(first_acct.as_str(), "acct-20x-a" | "acct-20x-b"));
    assert!(matches!(second_acct.as_str(), "acct-20x-a" | "acct-20x-b"));

    // 4. Error cleanly when nothing in the fallback list can match.
    conn.handle_line(
        json!({
            "jsonrpc": "2.0",
            "id": 7,
            "method": "session/new",
            "params": {
                "cwd": tmp.path().display().to_string(),
                "mcpServers": [],
                "_meta": { "omni": { "models": ["nonexistent/alpha", "nonexistent/beta"] } }
            }
        })
        .to_string(),
    );
    let err_line = tokio::time::timeout(Duration::from_secs(5), out_rx.recv())
        .await
        .unwrap()
        .unwrap();
    let err_json: Value = serde_json::from_str(&err_line).unwrap();
    assert!(err_json.get("error").is_some(), "expected unmatched route error");

    // 5. Ordered fallback list + restart-from-start on failure!
    //    Suppose `models = ["claude/sonnet", "acct-1x/mock-fail-429"]`:
    //    - When session is created, `claude/sonnet` is unavailable (no match), so Omni lands on
    //      index 1 (`acct-1x/mock-fail-429`).
    //    - Before the turn runs, `claude/sonnet` becomes available (via replacement rule -> `mock/smart`).
    //    - When `acct-1x/mock-fail-429` fails with 429, Omni re-runs `route_chain` FROM THE START
    //      (index 0), picks the newly available `claude/sonnet` (`mock-smart` on a 20x account),
    //      and completes the turn seamlessly!
    let (s_fo, _) = rpc_call(
        &conn,
        &mut out_rx,
        8,
        "session/new",
        json!({
            "cwd": tmp.path().display().to_string(),
            "mcpServers": [],
            "_meta": {
                "omni": {
                    "models": ["claude/sonnet", "acct-1x/mock-fail-429"]
                }
            }
        }),
    )
    .await;
    let fo_sid = s_fo["sessionId"].as_str().unwrap().to_owned();
    assert_eq!(
        s_fo["_meta"]["omni"]["route"]["selected"]["spec"],
        "acct-1x/mock-fail-429"
    );

    // Now index 0 (`claude/sonnet`) becomes available!
    let (mut cfg2, _) = rpc_call(&conn, &mut out_rx, 9, "_omni/routing/get", json!({})).await;
    cfg2["replacements"] = json!([
        {
            "id": "sonnet-now-available",
            "from": "claude/sonnet/latest/x/y",
            "to": "mock/smart/latest/x/y",
            "enabled": true
        }
    ]);
    let _ = rpc_call(&conn, &mut out_rx, 10, "_omni/routing/update", json!({ "config": cfg2 })).await;

    // Sending a prompt hits 429 on `acct-1x/mock-fail-429` -> restarts `route_chain` from index 0
    // -> succeeds on `acct-20x-*/mock-smart`!
    let (t1, _) = rpc_call(
        &conn,
        &mut out_rx,
        11,
        "session/prompt",
        json!({
            "sessionId": fo_sid,
            "prompt": [{ "type": "text", "text": "restart from start failover" }]
        }),
    )
    .await;
    assert_eq!(t1["stopReason"], "end_turn");
    let fo_to = t1["_meta"]["omni"]["failover"]["to"].as_str().unwrap();
    assert!(
        fo_to.ends_with("/mock-smart") && fo_to.starts_with("acct-20x-"),
        "expected restart-from-start failover to 20x mock-smart, got: {fo_to}"
    );

    // 6. Reset `design` category back to upstream/default via `_omni/routing/reset_category`.
    let (reset_cfg, _) = rpc_call(
        &conn,
        &mut out_rx,
        12,
        "_omni/routing/reset_category",
        json!({ "categoryId": "design" }),
    )
    .await;
    assert!(
        reset_cfg["categories"]["design"]["models"]
            .as_array()
            .unwrap()
            .iter()
            .any(|m| m.as_str().unwrap().contains("gemini/neon"))
    );
}

#[tokio::test]
async fn pending_sign_in_keeps_daemon_awake_until_it_finishes() {
    use omni_core::engine::PowerState;

    let tmp = tempfile::tempdir().unwrap();
    // 1s idle sleep: without the pending sign-in, Omni would sleep and shut the plugin down.
    let engine = OmniEngine::open_with_sleep_timeout(
        OmniPaths::new(tmp.path().join("omni-home")),
        Duration::from_secs(1),
    )
    .unwrap();
    let pkg_dir = stage_mock_plugin_dir(tmp.path());
    engine
        .install_plugin(pkg_dir.to_str().unwrap())
        .await
        .unwrap();
    engine
        .create_account("acct-oauth".into(), "mock".into(), None)
        .unwrap();

    let step = engine
        .auth_start("acct-oauth", "mock".into(), "oauth".into())
        .await
        .unwrap();
    let step_id = match step {
        AuthStep::OAuth { step_id, .. } => step_id,
        other => panic!("expected an oauth step, got {other:?}"),
    };
    assert!(engine.has_pending_auth());

    // Well past the idle timeout, the plugin holding the sign-in must still be running.
    tokio::time::sleep(Duration::from_secs(3)).await;
    assert_eq!(engine.power_state(), PowerState::Active);

    let done = engine
        .auth_submit("acct-oauth", step_id, json!({ "code": "abc" }))
        .await
        .unwrap();
    assert!(matches!(
        done,
        AuthStep::Done {
            status: AuthStatus::Authenticated,
            ..
        }
    ));
    assert!(!engine.has_pending_auth());

    // With nothing pending, idle sleep resumes.
    let mut slept = false;
    for _ in 0..50 {
        tokio::time::sleep(Duration::from_millis(100)).await;
        if engine.power_state() == PowerState::Sleeping {
            slept = true;
            break;
        }
    }
    assert!(slept, "Omni should sleep once no sign-in is pending");
    engine.shutdown().await;
}

#[tokio::test]
async fn streams_failures_and_continues_one_turn_across_multiple_targets() {
    let tmp = tempfile::tempdir().unwrap();
    let engine = OmniEngine::open(OmniPaths::new(tmp.path().join("omni-home"))).unwrap();
    let pkg = stage_mock_plugin_dir(tmp.path());
    engine.install_plugin(pkg.to_str().unwrap()).await.unwrap();
    for id in ["first", "backup", "removed"] {
        engine
            .create_account(id.into(), "mock".into(), None)
            .unwrap();
    }
    let (tx, mut rx) = mpsc::unbounded_channel();
    let conn = AcpConnection::new(Arc::clone(&engine), tx);
    rpc_call(&conn, &mut rx, 1, "_omni/subscribe", json!({})).await;
    let (session, _) = rpc_call(
        &conn,
        &mut rx,
        2,
        "session/new",
        json!({
            "cwd": tmp.path(), "mcpServers": [],
            "_meta": {"omni": {"models": ["first/mock-setup-401", "removed/mock-fast"]}}
        }),
    )
    .await;
    let sid = session["sessionId"].as_str().unwrap();
    let backups = [
        "first/mock-limit-after-thought",
        "first/mock-down-after-progress",
        "backup/mock-fast",
    ];
    rpc_call(
        &conn,
        &mut rx,
        3,
        "session/set_config_option",
        json!({
            "sessionId": sid, "configId": "fallback_targets", "value": backups.join(",")
        }),
    )
    .await;
    let (result, mut notifications) = rpc_call(
        &conn,
        &mut rx,
        4,
        "session/prompt",
        json!({
            "sessionId": sid, "prompt": [{"type":"text", "text":"update the button"}]
        }),
    )
    .await;
    assert_eq!(result["stopReason"], "end_turn");
    assert_eq!(result["_meta"]["omni"]["failover"]["to"], backups[2]);

    // The independent event stream can deliver the final event after the RPC reply.
    tokio::time::timeout(Duration::from_secs(3), async {
        while !notifications
            .iter()
            .any(|n| n["params"]["event"]["type"] == "turn_end")
        {
            notifications.push(serde_json::from_str(&rx.recv().await.unwrap()).unwrap());
        }
    })
    .await
    .unwrap();
    let events: Vec<_> = notifications
        .iter()
        .filter(|n| n["method"] == "_omni/event" && n["params"]["kind"] == "session_event")
        .map(|n| &n["params"]["event"])
        .filter(|e| e["session_id"] == sid)
        .collect();
    let failures: Vec<_> = events.iter().filter(|e| e["type"] == "error").collect();
    assert_eq!(failures.len(), 3);
    for (failure, kind) in failures.iter().zip(["auth", "limit", "unavailable"]) {
        assert_eq!(failure["kind"], kind);
        assert_eq!(failure["retryable"], true);
        assert_eq!(failure["account_id"], "first");
        assert!(failure["message"].as_str().is_some_and(|m| !m.is_empty()));
    }
    let switches: Vec<_> = events.iter().filter(|e| e["kind"] == "failover").collect();
    assert_eq!(switches.len(), 3);
    for ((switch, failure), target) in switches.iter().zip(failures).zip(backups) {
        assert_eq!(switch["detail"]["reason"], failure["message"]);
        let to = &switch["detail"]["to"];
        assert_eq!(
            format!(
                "{}/{}",
                to["accountId"].as_str().unwrap(),
                to["model"].as_str().unwrap()
            ),
            target
        );
    }
    for ty in ["user", "tool_call", "tool_result", "turn_end"] {
        assert_eq!(events.iter().filter(|e| e["type"] == ty).count(), 1, "{ty}");
    }
    assert!(events.iter().all(|e| e["turn"] == events[0]["turn"]));
    let reply = events
        .iter()
        .find(|e| e["account_id"] == "backup" && e["type"] == "text")
        .unwrap()["blocks"][0]["text"]
        .as_str()
        .unwrap();
    assert!(
        reply.contains("Continue the interrupted user request"),
        "{reply}"
    );
    assert_eq!(reply.matches("update the button").count(), 1);
    assert!(reply.contains("Saved progress.") && reply.contains("Updated PrimaryButton"));
    let conductor = engine.load_session(sid).await.unwrap();
    assert_eq!(
        conductor
            .meta_snapshot()
            .await
            .active_target
            .unwrap()
            .to_spec(),
        backups[2]
    );

    // A cleared fallback must stay cleared, even when the old selectors still resolve.
    rpc_call(
        &conn,
        &mut rx,
        5,
        "session/set_config_option",
        json!({
            "sessionId": sid, "configId":"route", "value":"first/mock-fail-429,backup/mock-fast"
        }),
    )
    .await;
    rpc_call(
        &conn,
        &mut rx,
        6,
        "session/set_config_option",
        json!({
            "sessionId": sid, "configId":"fallback_targets", "value":""
        }),
    )
    .await;
    let error = conductor
        .prompt(vec![omni_protocol::AcpContentBlock::Text {
            text: "next".into(),
        }])
        .await
        .unwrap_err();
    assert!(error.contains("429"));
    let log = engine.read_session_events(sid, None).unwrap();
    assert!(matches!(
        log[log.len() - 2].payload,
        EventPayload::Error {
            retryable: false,
            ..
        }
    ));
    assert!(matches!(
        log.last().unwrap().payload,
        EventPayload::TurnEnd {
            stop_reason: omni_protocol::TurnStopReason::Error,
            ..
        }
    ));
}

#[tokio::test]
async fn cancellation_reported_as_rpc_failure_does_not_start_backup() {
    use omni_core::conductor::SessionBroadcast;
    use omni_protocol::{AcpContentBlock, ModelTarget};
    let tmp = tempfile::tempdir().unwrap();
    let engine = OmniEngine::open(OmniPaths::new(tmp.path().join("omni-home"))).unwrap();
    let pkg = stage_mock_plugin_dir(tmp.path());
    engine.install_plugin(pkg.to_str().unwrap()).await.unwrap();
    engine
        .create_account("work".into(), "mock".into(), None)
        .unwrap();
    let session = engine
        .create_session_full(
            None,
            None,
            tmp.path().display().to_string(),
            None,
            Default::default(),
            Default::default(),
            Some(ModelTarget::parse_spec("work/mock-cancel-rpc").unwrap()),
            vec![ModelTarget::parse_spec("work/mock-fast").unwrap()],
            vec![],
        )
        .await
        .unwrap();
    let mut rx = session.subscribe();
    let task = Arc::clone(&session);
    let prompt = tokio::spawn(async move {
        task.prompt(vec![AcpContentBlock::Text {
            text: "slow".into(),
        }])
        .await
    });
    tokio::time::timeout(Duration::from_secs(5), async {
        while !matches!(rx.recv().await.unwrap(), SessionBroadcast::AcpUpdate(_)) {}
        session.cancel().await;
        assert_eq!(prompt.await.unwrap().unwrap().stop_reason, "cancelled");
    })
    .await
    .unwrap();
    assert_eq!(
        session.meta_snapshot().await.active_target.unwrap().model,
        "mock-cancel-rpc"
    );
}

/// "When claude-1 reaches 20%, switch to codex-2", for a session that is already running.
#[tokio::test]
async fn switching_keeps_the_chosen_effort_and_the_rotation() {
    use omni_protocol::{AcpContentBlock, ModelTarget};

    let tmp = tempfile::tempdir().unwrap();
    let engine = OmniEngine::open(OmniPaths::new(tmp.path().join("omni-home"))).unwrap();
    let pkg_dir = stage_mock_plugin_dir(tmp.path());
    engine.install_plugin(pkg_dir.to_str().unwrap()).await.unwrap();
    for (id, percent) in [("a-1", "85"), ("a-2", "85"), ("a-3", "85")] {
        engine.create_account(id.into(), "mock".into(), None).unwrap();
        let AuthStep::Form { step_id, .. } =
            engine.auth_start(id, "primary".into(), "api_key".into()).await.unwrap()
        else {
            panic!("expected form");
        };
        engine.auth_submit(id, step_id, json!({ "api_key": format!("sk-{id}") })).await.unwrap();
        fs::write(engine.registry.account_dir(id).join("mock_cache_ttl"), "1").unwrap();
        fs::write(engine.registry.account_dir(id).join("mock_quota_5h"), percent).unwrap();
    }
    let mut cfg = engine.get_routing_config();
    cfg.switch_algorithms.get_mut("round_robin").unwrap().switch_at_percent = 80;
    engine.update_routing_config(cfg).unwrap();

    let current = ModelTarget {
        account_id: "a-1".into(),
        model: "mock-smart".into(),
        effort: Some("low".into()),
        fast_mode: false,
    };
    let chain = vec!["mock/smart/latest/high".to_owned()];
    // Every account is just as full, so the session stays and new sessions still take turns.
    let mut order = Vec::new();
    for _ in 0..6 {
        let picked = engine.resolve_route(&chain, None, None, true).await.unwrap().selected.unwrap();
        order.push(picked.account_id);
        assert_eq!(engine.plan_switch(&current, chain.clone(), Default::default()).await, None);
    }
    assert_eq!(order[..3], order[3..]);
    assert_eq!(order.iter().collect::<std::collections::HashSet<_>>().len(), 3, "{order:?}");

    fs::write(engine.registry.account_dir("a-2").join("mock_quota_5h"), "10").unwrap();
    tokio::time::sleep(Duration::from_millis(1100)).await;
    let (to, reason) =
        engine.plan_switch(&current, chain.clone(), Default::default()).await.unwrap();
    assert_eq!((to.to_spec().as_str(), to.effort.as_deref()), ("a-2/mock-smart", Some("low")));
    assert_eq!(reason, "a-1 is at 85% (switches at 80%)");
    let refused = std::collections::HashSet::from(["a-2/mock-smart".to_owned()]);
    assert_eq!(engine.plan_switch(&current, chain.clone(), refused).await, None);

    // Least busy sees a running turn, and sees it end.
    let cwd = tmp.path().display().to_string();
    let session = engine
        .create_session(None, cwd, None, Default::default(), Default::default(), Some(current), vec![])
        .await
        .unwrap();
    assert_eq!(session.running_account().await, None);
    let (_, ()) = tokio::join!(
        session.prompt(vec![AcpContentBlock::Text { text: "slow".into() }]),
        async {
            tokio::time::sleep(Duration::from_millis(500)).await;
            assert_eq!(session.running_account().await.as_deref(), Some("a-1"));
            session.cancel().await;
        }
    );
    assert_eq!(session.running_account().await, None);
    engine.shutdown().await;
}

#[tokio::test]
async fn custom_rule_moves_a_running_session_between_turns() {
    use omni_core::conductor::SessionConductor;
    use omni_protocol::{
        AcpContentBlock, MetaKind, ModelTarget, SessionPromptResult, SwitchRule, SystemPromptConfig,
    };

    async fn say(session: &SessionConductor, text: &str) -> Result<SessionPromptResult, String> {
        let block = AcpContentBlock::Text { text: text.into() };
        tokio::time::timeout(Duration::from_secs(15), session.prompt(vec![block])).await.unwrap()
    }
    fn omni(result: &SessionPromptResult, key: &str) -> Value {
        result.meta.as_ref().map(|m| m["omni"][key].clone()).unwrap_or(Value::Null)
    }

    let tmp = tempfile::tempdir().unwrap();
    let engine = OmniEngine::open(OmniPaths::new(tmp.path().join("omni-home"))).unwrap();
    let pkg_dir = stage_mock_plugin_dir(tmp.path());
    engine.install_plugin(pkg_dir.to_str().unwrap()).await.unwrap();
    for id in ["claude-1", "codex-2", "slow"] {
        engine.create_account(id.into(), "mock".into(), None).unwrap();
        let AuthStep::Form { step_id, .. } =
            engine.auth_start(id, "primary".into(), "api_key".into()).await.unwrap()
        else {
            panic!("expected form");
        };
        engine.auth_submit(id, step_id, json!({ "api_key": format!("sk-{id}") })).await.unwrap();
        fs::write(engine.registry.account_dir(id).join("mock_cache_ttl"), "1").unwrap();
    }
    let set_usage = |id: &str, percent: &str| {
        fs::write(engine.registry.account_dir(id).join("mock_quota_5h"), percent).unwrap();
    };
    let next_reading = || tokio::time::sleep(Duration::from_millis(1100));
    let open = async |target: &str| {
        let cwd = tmp.path().display().to_string();
        let target = Some(ModelTarget::parse_spec(target).unwrap());
        let prompt = SystemPromptConfig { mode: Default::default(), text: "be kind".into() };
        engine
            .create_session(None, cwd, Some(prompt), Default::default(), Default::default(), target, vec![])
            .await
            .unwrap()
    };

    let mut cfg = engine.get_routing_config();
    cfg.switch_algorithms.get_mut("round_robin").unwrap().rules = vec![SwitchRule {
        id: "claude-to-codex".into(),
        enabled: true,
        account: "claude-1".into(),
        used_percent: 20,
        window_secs: Some(18_000),
        to: "codex-2/mock-fast".into(),
    }];
    engine.update_routing_config(cfg).unwrap();

    set_usage("claude-1", "5");
    fs::write(engine.registry.account_dir("codex-2").join("mock_ignores_system_prompt"), "").unwrap();
    let session = open("claude-1/mock-smart").await;
    let first = say(&session, "remember the blue door").await.unwrap();
    assert_eq!(omni(&first, "switched"), Value::Null);

    set_usage("claude-1", "20");
    next_reading().await;
    let second = say(&session, "which door").await.unwrap();
    let switched = omni(&second, "switched");
    assert_eq!(switched["from"], "claude-1/mock-smart");
    assert_eq!(switched["to"], "codex-2/mock-fast");
    assert_eq!(switched["reason"], "claude-1 is at 20% (your rule: 20%)");
    assert_eq!(session.meta_snapshot().await.active_target.unwrap().to_spec(), "codex-2/mock-fast");

    let events = engine.read_session_events(&session.session_id(), None).unwrap();
    let reply: String = events
        .iter()
        .rev()
        .find_map(|e| match &e.payload {
            EventPayload::Text { blocks } => Some(serde_json::to_string(blocks).unwrap()),
            _ => None,
        })
        .unwrap();
    assert!(reply.contains("codex-2/mock-fast") && reply.contains("blue door"), "{reply}");
    // A provider without its own system prompt gets it as text, also when it joins later on.
    assert!(reply.contains("<system_instructions_override>"), "{reply}");
    let switch = events
        .iter()
        .find(|e| matches!(&e.payload, EventPayload::Meta { kind: MetaKind::AccountSwitched, .. }))
        .unwrap();
    let message = events.iter().rfind(|e| matches!(&e.payload, EventPayload::User { .. })).unwrap();
    assert_eq!(switch.turn, message.turn);

    // It stays there, even when the first account frees up again.
    set_usage("claude-1", "0");
    next_reading().await;
    let third = say(&session, "still here").await.unwrap();
    assert_eq!(omni(&third, "switched"), Value::Null);
    assert_eq!(session.meta_snapshot().await.active_target.unwrap().to_spec(), "codex-2/mock-fast");

    // The provider can refuse before the reading catches up. The rule still decides where to go.
    let refused = open("claude-1/mock-fail-429").await;
    let result = say(&refused, "hello").await.unwrap();
    assert_eq!(omni(&result, "failover")["to"], "codex-2/mock-fast");

    // A destination that refuses is not tried again on the next message.
    let send_to = |target: &str| {
        let mut cfg = engine.get_routing_config();
        cfg.switch_algorithms.get_mut("round_robin").unwrap().rules[0].to = target.into();
        engine.update_routing_config(cfg).unwrap();
    };
    send_to("codex-2/mock-fail-429");
    set_usage("claude-1", "30");
    next_reading().await;
    let bounced = open("claude-1/mock-smart").await;
    let result = say(&bounced, "hello").await.unwrap();
    assert_eq!(omni(&result, "switched")["to"], "codex-2/mock-fail-429");
    assert_eq!(omni(&result, "failover")["to"], "claude-1/mock-smart");
    assert_eq!(say(&bounced, "hello again").await.unwrap().meta, None);
    send_to("codex-2/mock-fast");

    // With the rule off, the session keeps its account.
    let mut cfg = engine.get_routing_config();
    cfg.switch_algorithms.get_mut("round_robin").unwrap().rules[0].enabled = false;
    engine.update_routing_config(cfg).unwrap();
    set_usage("claude-1", "90");
    next_reading().await;
    let kept = open("claude-1/mock-smart").await;
    assert_eq!(omni(&say(&kept, "hello").await.unwrap(), "switched"), Value::Null);

    // An unrelated account's provider hangs. Without rules, a refused session does not wait for it.
    let hang = |secs: &str| {
        fs::write(engine.registry.account_dir("slow").join("mock_limits_delay_secs"), secs).unwrap();
    };
    let refused = open("claude-1/mock-smart").await;
    refused.set_model_target(ModelTarget::parse_spec("claude-1/mock-fail-429").unwrap()).await.unwrap();
    let moving = open("claude-1/mock-smart").await;
    hang("30");
    next_reading().await;
    let started = std::time::Instant::now();
    let _ = say(&refused, "hello").await;
    assert!(started.elapsed() < Duration::from_secs(3), "{:?}", started.elapsed());

    // With a rule, a session waits a few seconds at most and then moves on the last readings.
    let mut cfg = engine.get_routing_config();
    cfg.switch_algorithms.get_mut("round_robin").unwrap().rules[0].enabled = true;
    engine.update_routing_config(cfg).unwrap();
    // Stop works during that wait, and a stopped message does not move the session.
    let started = std::time::Instant::now();
    let (stopped, ()) = tokio::join!(say(&moving, "never mind"), async {
        tokio::time::sleep(Duration::from_millis(300)).await;
        moving.cancel().await;
    });
    assert_eq!(stopped.unwrap().stop_reason, "cancelled");
    assert!(started.elapsed() < Duration::from_secs(2), "{:?}", started.elapsed());
    assert_eq!(moving.meta_snapshot().await.active_target.unwrap().to_spec(), "claude-1/mock-smart");

    let moved = say(&moving, "hello").await.unwrap();
    assert_eq!(omni(&moved, "switched")["to"], "codex-2/mock-fast");
    assert!(started.elapsed() < Duration::from_secs(10), "{:?}", started.elapsed());
    // Only one message pays for the slow provider.
    let next = open("claude-1/mock-smart").await;
    let started = std::time::Instant::now();
    assert_eq!(omni(&say(&next, "hello").await.unwrap(), "switched")["to"], "codex-2/mock-fast");
    assert!(started.elapsed() < Duration::from_secs(3), "{:?}", started.elapsed());

    hang("0");
    engine.shutdown().await;
}
