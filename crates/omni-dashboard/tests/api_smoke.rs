//! Integration test proving the standalone dashboard serves embedded UI assets AND
//! operates purely as an ACP v1 JSON-RPC 2.0 WebSocket client over `/acp` — including
//! bridging over a real Omni ACP Unix domain socket (`AcpUpstream::UnixSocket`).

use std::net::SocketAddr;
use std::sync::Arc;

use futures::{SinkExt, StreamExt};
use omni_core::acp_server::serve_acp_stream;
use omni_core::{OmniEngine, OmniPaths};
use omni_dashboard::AcpUpstream;
use serde_json::{Value, json};
use tokio::io::BufReader;
use tokio::net::UnixListener;
use tokio_tungstenite::tungstenite::Message;

async fn ws_rpc(
    ws: &mut tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
    id: i64,
    method: &str,
    params: Value,
) -> (Value, Vec<Value>) {
    let req = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
    ws.send(Message::Text(req.to_string().into())).await.unwrap();

    let mut notifs = Vec::new();
    while let Some(Ok(Message::Text(text))) = ws.next().await {
        let val: Value = serde_json::from_str(&text).unwrap();
        if val.get("id").and_then(Value::as_i64) == Some(id) && val.get("method").is_none() {
            assert!(val.get("error").is_none(), "RPC `{method}` error: {val}");
            return (val["result"].clone(), notifs);
        }
        if val.get("method").is_some() {
            notifs.push(val);
        }
    }
    panic!("websocket closed waiting for `{method}`");
}

#[tokio::test]
async fn standalone_dashboard_bridges_pure_acp_over_unix_socket() {
    let tmp = tempfile::tempdir().unwrap();
    let paths = OmniPaths::new(tmp.path().join("home"));
    let engine = OmniEngine::open(paths.clone()).unwrap();

    // 1. Start a real Omni ACP Unix socket server (exactly like `omni daemon`).
    let sock_path = paths.socket_path();
    let unix_listener = UnixListener::bind(&sock_path).unwrap();
    let accept_engine = Arc::clone(&engine);
    let unix_srv = tokio::spawn(async move {
        while let Ok((stream, _)) = unix_listener.accept().await {
            let eng = Arc::clone(&accept_engine);
            tokio::spawn(async move {
                let (r, w) = stream.into_split();
                let _ = serve_acp_stream(eng, BufReader::new(r), w).await;
            });
        }
    });

    // 2. Start the standalone dashboard bridging `/acp` -> Unix socket (zero REST handlers!).
    let app = omni_dashboard::build_router(AcpUpstream::UnixSocket(sock_path));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr: SocketAddr = listener.local_addr().unwrap();
    let http_srv = tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });

    // 3. Verify embedded static SPA assets are served and zero bespoke `/api/*` routes exist.
    let http = reqwest::Client::new();
    let html = http
        .get(format!("http://{addr}/"))
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    assert!(
        html.contains("Omni · Team of Silicons"),
        "expected Silicon UI dashboard HTML, got: {html}"
    );
    assert!(html.contains("data-corners=\"squircle\""));

    // Extract the built Vite module script and verify it speaks pure ACP (no `/api/` REST calls).
    let script_src = html
        .split("src=\"")
        .nth(1)
        .and_then(|s| s.split('"').next())
        .expect("vite module script src in index.html");
    let js = http
        .get(format!("http://{addr}{script_src}"))
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    assert!(js.contains("_omni/plugins/list"), "expected ACP _omni/* methods in bundle");
    assert!(!js.contains("\"/api/"), "dashboard UI must speak pure ACP, not /api/* REST");

    // Browsers get the bundle exactly as embedded: gzip-compressed.
    let gz = http
        .get(format!("http://{addr}{script_src}"))
        .header("accept-encoding", "gzip")
        .send()
        .await
        .unwrap();
    assert_eq!(gz.headers().get("content-encoding").unwrap(), "gzip");
    assert!(gz.bytes().await.unwrap().len() < js.len() / 2);

    // 4. Connect as a pure ACP WebSocket client on `ws://<addr>/acp` (exact same path the browser uses).
    let (mut ws, _) = tokio_tungstenite::connect_async(format!("ws://{addr}/acp"))
        .await
        .unwrap();

    let (init, _) = ws_rpc(
        &mut ws,
        1,
        "initialize",
        json!({ "protocolVersion": 1, "clientCapabilities": {} }),
    )
    .await;
    assert_eq!(init["protocolVersion"], 1);
    assert_eq!(init["agentInfo"]["name"], "omni");

    let (health, _) = ws_rpc(&mut ws, 2, "_omni/health", json!({})).await;
    assert_eq!(health["ok"], true);

    let (sub, _) = ws_rpc(&mut ws, 3, "_omni/subscribe", json!({})).await;
    assert_eq!(sub["subscribed"], true);

    // Install mock plugin + create account + run dynamic actions + check limits — all over ACP!
    let exe = std::env::current_exe().unwrap();
    let mock_bin = exe
        .parent()
        .and_then(|p| p.parent())
        .unwrap()
        .join("omni-plugin-mock");
    if mock_bin.is_file() {
        let pkg = tmp.path().join("mock-pkg");
        std::fs::create_dir_all(&pkg).unwrap();
        std::fs::copy(&mock_bin, pkg.join("omni-plugin-mock")).unwrap();
        std::fs::write(
            pkg.join("plugin.toml"),
            "id = \"mock\"\nname = \"Mock\"\nversion = \"0.1.0\"\nentrypoint = \"./omni-plugin-mock\"\nisolation = \"account_dir\"\n",
        )
        .unwrap();

        let (inst, _) = ws_rpc(
            &mut ws,
            4,
            "_omni/plugins/install",
            json!({ "source": pkg.display().to_string() }),
        )
        .await;
        assert_eq!(inst["actions"].as_array().unwrap().len(), 2);

        let (ping, _) = ws_rpc(
            &mut ws,
            5,
            "_omni/plugins/run_action",
            json!({ "pluginId": "mock", "actionId": "ping", "payload": {} }),
        )
        .await;
        assert_eq!(ping["ok"], true);

        let _ = ws_rpc(
            &mut ws,
            6,
            "_omni/accounts/create",
            json!({ "id": "m1", "pluginId": "mock" }),
        )
        .await;

        let (set_q, _) = ws_rpc(
            &mut ws,
            7,
            "_omni/plugins/run_action",
            json!({ "pluginId": "mock", "actionId": "set_quota", "accountId": "m1", "payload": { "used_percent": 77 } }),
        )
        .await;
        assert_eq!(set_q["ok"], true);

        let (lims, _) = ws_rpc(&mut ws, 8, "_omni/limits/get", json!({ "accountId": "m1" })).await;
        assert_eq!(lims[0]["meters"][0]["usedRatio"], 0.77);

        let (sess, _) = ws_rpc(
            &mut ws,
            9,
            "session/new",
            json!({
                "cwd": tmp.path().display().to_string(),
                "mcpServers": [],
                "_meta": { "omni": { "model": "m1/mock-smart" } }
            }),
        )
        .await;
        let sid = sess["sessionId"].as_str().unwrap();

        let (prompt_res, notifs) = ws_rpc(
            &mut ws,
            10,
            "session/prompt",
            json!({ "sessionId": sid, "prompt": [{ "type": "text", "text": "hello over pure acp" }] }),
        )
        .await;
        assert_eq!(prompt_res["stopReason"], "end_turn");
        assert!(
            notifs.iter().any(|n| n["method"] == "session/update"),
            "expected live ACP session/update notifications over /acp websocket"
        );
    }

    http_srv.abort();
    unix_srv.abort();
    engine.shutdown().await;
}
