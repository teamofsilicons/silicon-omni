//! Standalone Omni Web Dashboard server — pure static UI + `/acp` WebSocket bridge.
//!
//! Zero bespoke REST endpoints and zero separate code paths: the browser UI is a
//! genuine **ACP v1 JSON-RPC 2.0 client** talking over `ws://<host>/acp`, bridged
//! directly to Omni's ACP Unix socket (`~/.omni/omni.sock`) or an embedded `OmniEngine`.
//!
//! Whoever reaches `/acp` controls Omni, so `access` lets in only the dashboard's own page and
//! clients that hold the key of this run.

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use axum::Router;
use axum::extract::State;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::http::{HeaderMap, HeaderValue, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use futures::{SinkExt, StreamExt};
use omni_core::OmniEngine;
use omni_core::acp_server::AcpConnection;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::UnixStream;
use tokio::sync::mpsc;

mod access;

use access::Access;

mod embedded {
    include!(concat!(env!("OUT_DIR"), "/embedded_ui.rs"));
}

/// Where `/acp` WebSocket connections forward ACP JSON-RPC 2.0 traffic.
#[derive(Clone)]
pub enum AcpUpstream {
    /// Standalone mode: bridge every browser WebSocket to Omni's ACP Unix socket (`~/.omni/omni.sock`).
    UnixSocket(PathBuf),
    /// Embedded mode (e.g. in-process tests without a Unix socket): attach directly to `AcpConnection`.
    Embedded(Arc<OmniEngine>),
}

#[derive(Clone)]
struct Dashboard {
    upstream: AcpUpstream,
    access: Access,
}

pub fn build_router(upstream: AcpUpstream) -> Router {
    let access = Access::new();
    Router::new()
        .route("/acp", get(ws_acp))
        .route("/acp/token", get(acp_token))
        .fallback(serve_ui_asset)
        .layer(axum::middleware::from_fn_with_state(access.clone(), access::guard))
        .with_state(Dashboard { upstream, access })
}

pub async fn serve(upstream: AcpUpstream, addr: SocketAddr) -> anyhow::Result<()> {
    let app = build_router(upstream);
    let listener = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!(%addr, "omni standalone ACP dashboard listening");
    axum::serve(listener, app).await?;
    Ok(())
}

/// The key of this run. Only the dashboard's own page can read the answer: `access::guard` turns
/// other websites away, and without CORS headers a browser would not show it to them either.
async fn acp_token(State(dashboard): State<Dashboard>) -> Response {
    ([(header::CACHE_CONTROL, "no-store")], dashboard.access.key().to_owned()).into_response()
}

async fn ws_acp(
    State(dashboard): State<Dashboard>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Response {
    if !dashboard.access.has_key(&headers) {
        return (StatusCode::UNAUTHORIZED, "Get the key from /acp/token first.").into_response();
    }
    ws.protocols([access::PROTOCOL]).on_upgrade(move |socket| async move {
        match dashboard.upstream {
            AcpUpstream::UnixSocket(path) => bridge_ws_to_unix_socket(socket, path).await,
            AcpUpstream::Embedded(engine) => bridge_ws_to_embedded(socket, engine).await,
        }
    })
}

/// Pure transparent byte/line bridge: browser WebSocket <-> Omni's ACP Unix socket.
async fn bridge_ws_to_unix_socket(socket: WebSocket, sock_path: PathBuf) {
    let stream = match UnixStream::connect(&sock_path).await {
        Ok(s) => s,
        Err(err) => {
            tracing::warn!(socket = %sock_path.display(), "failed to connect to omni ACP socket: {err}");
            return;
        }
    };
    let (sock_r, mut sock_w) = stream.into_split();
    let (mut ws_tx, mut ws_rx) = socket.split();

    let sock_to_ws = tokio::spawn(async move {
        let mut lines = BufReader::new(sock_r).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            if ws_tx.send(Message::Text(line.into())).await.is_err() {
                break;
            }
        }
    });

    let ws_to_sock = tokio::spawn(async move {
        while let Some(Ok(msg)) = ws_rx.next().await {
            if let Message::Text(text) = msg {
                for line in text.lines() {
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    let mut frame = trimmed.to_owned();
                    frame.push('\n');
                    if sock_w.write_all(frame.as_bytes()).await.is_err() {
                        return;
                    }
                }
                if sock_w.flush().await.is_err() {
                    return;
                }
            }
        }
    });

    tokio::select! {
        _ = sock_to_ws => {}
        _ = ws_to_sock => {}
    }
}

async fn bridge_ws_to_embedded(socket: WebSocket, engine: Arc<OmniEngine>) {
    let (mut sink, mut stream) = socket.split();
    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<String>();
    let conn = AcpConnection::new(engine, out_tx);

    let writer = tokio::spawn(async move {
        while let Some(line) = out_rx.recv().await {
            if sink.send(Message::Text(line.into())).await.is_err() {
                break;
            }
        }
    });

    while let Some(Ok(msg)) = stream.next().await {
        if let Message::Text(text) = msg {
            for line in text.lines() {
                conn.handle_line(line.to_owned());
            }
        }
    }

    drop(conn);
    let _ = writer.await;
}

async fn serve_ui_asset(uri: Uri) -> Response {
    let raw = uri.path().trim_start_matches('/');
    let target = if raw.is_empty() { "index.html" } else { raw };

    if let Some((mime, bytes)) = embedded::get_asset(target) {
        return asset_response(mime, bytes);
    }
    if !target.contains('.')
        && let Some((mime, bytes)) = embedded::get_asset("index.html")
    {
        return asset_response(mime, bytes);
    }

    (
        StatusCode::OK,
        [(header::CONTENT_TYPE, HeaderValue::from_static("text/html; charset=utf-8"))],
        "<!doctype html><html><body style=\"font-family:system-ui;padding:2rem;background:#0b0d10;color:#e6edf3\">\
         <h1>Omni ACP Dashboard</h1>\
         <p>Embedded UI assets were missing at build time. Connect an ACP WebSocket client at <code>/acp</code>.</p></body></html>",
    )
        .into_response()
}

fn asset_response(mime: &'static str, bytes: &'static [u8]) -> Response {
    (
        StatusCode::OK,
        [(header::CONTENT_TYPE, HeaderValue::from_static(mime))],
        bytes,
    )
        .into_response()
}
