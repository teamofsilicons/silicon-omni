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
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::{Error, Message};

type Ws = tokio_tungstenite::WebSocketStream<
    tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
>;

/// Connects like the dashboard page does. `None` leaves a header as it is or out.
async fn connect(
    addr: SocketAddr,
    host: Option<&str>,
    origin: Option<&str>,
    key: Option<&str>,
) -> Result<Ws, u16> {
    let mut request = format!("ws://{addr}/acp").into_client_request().unwrap();
    let headers = request.headers_mut();
    if let Some(host) = host {
        headers.insert("host", host.parse().unwrap());
    }
    if let Some(origin) = origin {
        headers.insert("origin", origin.parse().unwrap());
    }
    if let Some(key) = key {
        headers.insert("sec-websocket-protocol", format!("omni-acp, {key}").parse().unwrap());
    }
    match tokio_tungstenite::connect_async(request).await {
        Ok((ws, _)) => Ok(ws),
        Err(Error::Http(response)) => Err(response.status().as_u16()),
        Err(err) => panic!("unexpected failure: {err}"),
    }
}

async fn get_key(addr: SocketAddr) -> String {
    reqwest::get(format!("http://{addr}/acp/token")).await.unwrap().text().await.unwrap()
}

async fn start(engine: &Arc<OmniEngine>) -> SocketAddr {
    let app = omni_dashboard::build_router(AcpUpstream::Embedded(Arc::clone(engine)));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    addr
}

#[tokio::test]
async fn other_websites_cannot_use_normal_requests() {
    let tmp = tempfile::tempdir().unwrap();
    let engine = OmniEngine::open(OmniPaths::new(tmp.path().join("home"))).unwrap();
    let addr = start(&engine).await;
    let key = get_key(addr).await;
    assert_eq!(key.len(), 32);
    let (own, other_port) = (format!("http://{addr}"), format!("http://127.0.0.1:{}", addr.port() ^ 1));
    let evil_host = format!("evil.example:{}", addr.port());
    let evil_origin = format!("http://{evil_host}");

    let refused: &[&[(&str, &str)]] = &[
        &[("origin", "https://evil.example")],
        &[("origin", "null")],
        &[("origin", &other_port)],
        // A domain that was pointed at this computer: the browser believes it is the same site.
        &[("host", &evil_host)],
        &[("host", &evil_host), ("origin", &evil_origin), ("sec-fetch-site", "same-origin")],
        // Scripts, images and frames on another page, also one on another local port.
        &[("sec-fetch-site", "cross-site"), ("sec-fetch-mode", "no-cors"), ("sec-fetch-dest", "script")],
        &[("sec-fetch-site", "same-site"), ("sec-fetch-mode", "no-cors"), ("sec-fetch-dest", "image")],
        &[("sec-fetch-site", "cross-site"), ("sec-fetch-mode", "navigate"), ("sec-fetch-dest", "iframe")],
    ];
    let allowed: &[&[(&str, &str)]] = &[
        &[],
        &[("origin", &own)],
        &[("sec-fetch-site", "same-origin"), ("sec-fetch-mode", "cors")],
        &[("sec-fetch-site", "none"), ("sec-fetch-mode", "navigate"), ("sec-fetch-dest", "document")],
        // A link on the Omni website.
        &[("sec-fetch-site", "cross-site"), ("sec-fetch-mode", "navigate"), ("sec-fetch-dest", "document")],
    ];
    let http = reqwest::Client::new();
    for path in ["/", "/acp/token", "/index.html", "/acp"] {
        for method in [reqwest::Method::GET, reqwest::Method::POST, reqwest::Method::OPTIONS] {
            for headers in refused {
                let mut request = http.request(method.clone(), format!("http://{addr}{path}"));
                for (name, value) in *headers {
                    request = request.header(*name, *value);
                }
                let response = request.send().await.unwrap();
                assert_eq!(response.status(), 403, "{method} {path} {headers:?}");
                assert!(!response.headers().contains_key("access-control-allow-origin"));
                assert!(!response.text().await.unwrap().contains(&key));
            }
        }
    }
    for path in ["/", "/acp/token"] {
        for headers in allowed {
            let mut request = http.get(format!("http://{addr}{path}"));
            for (name, value) in *headers {
                request = request.header(*name, *value);
            }
            let response = request.send().await.unwrap();
            assert_eq!(response.status(), 200, "{path} {headers:?}");
            assert!(!response.headers().contains_key("access-control-allow-origin"));
            assert_eq!(response.headers()["x-frame-options"], "DENY");
        }
    }
    engine.shutdown().await;
}

#[tokio::test]
async fn other_websites_cannot_open_a_live_connection() {
    let tmp = tempfile::tempdir().unwrap();
    let engine = OmniEngine::open(OmniPaths::new(tmp.path().join("home"))).unwrap();
    let addr = start(&engine).await;
    let earlier = get_key(start(&engine).await).await;
    let key = get_key(addr).await;
    assert_ne!(key, earlier, "every start makes a new key");
    let own = format!("http://{addr}");
    let evil_host = format!("evil.example:{}", addr.port());
    let evil_origin = format!("http://{evil_host}");
    let localhost = format!("localhost:{}", addr.port());

    // Each check holds alone: these all have the right key.
    for (host, origin) in [
        (None, Some("https://evil.example")),
        (None, Some("null")),
        (None, Some("http://127.0.0.1:1")),
        (Some(&*evil_host), None),
        (Some(&*evil_host), Some(&*evil_origin)),
    ] {
        let result = connect(addr, host, origin, Some(&key)).await;
        assert_eq!(result.err(), Some(403), "{host:?} {origin:?}");
    }
    // And these all come from the right place, without the right key.
    for wrong in [None, Some("wrong"), Some(&*earlier)] {
        assert_eq!(connect(addr, None, Some(&own), wrong).await.err(), Some(401), "{wrong:?}");
        assert_eq!(connect(addr, None, None, wrong).await.err(), Some(401), "{wrong:?}");
    }
    for (host, origin) in [
        (None, Some(own.clone())),
        (None, None),
        (Some(&*localhost), Some(format!("http://{localhost}"))),
    ] {
        let mut ws = connect(addr, host, origin.as_deref(), Some(&key)).await.unwrap();
        let params = json!({ "protocolVersion": 1, "clientCapabilities": {} });
        let (init, _) = ws_rpc(&mut ws, 1, "initialize", params).await;
        assert_eq!(init["agentInfo"]["name"], "omni");
    }
    engine.shutdown().await;
}

async fn ws_rpc(
    ws: &mut Ws,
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

    // 4. Connect as a pure ACP WebSocket client on `ws://<addr>/acp` (exact same path the browser uses).
    let key = get_key(addr).await;
    let mut ws = connect(addr, None, Some(&format!("http://{addr}")), Some(&key)).await.unwrap();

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
