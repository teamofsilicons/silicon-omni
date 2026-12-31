//! Lightweight SDK for building out-of-process Omni plugins in Rust.
//!
//! Implement [`PluginHandler`] and call [`serve_stdio`] from `main()`.
//! Omni communicates with the plugin over line-delimited JSON-RPC 2.0 on stdio.

pub mod oauth;

use std::sync::Arc;
use std::time::Instant;

use async_trait::async_trait;
use omni_protocol::{
    AccountAuthReport, AccountDirParams, AuthLogoutParams, AuthMethodDescriptor,
    AuthMethodsResult, AuthStartParams, AuthStep, AuthSubmitParams, DiscardSessionParams,
    LimitsGetResult, ModelsListResult, PluginActionDescriptor, PluginActionsResult, PluginHealth, PluginPong,
    PrepareSpawnParams, RpcError, RpcMessage, RpcResponse, RunActionParams, RunActionResult,
    SeedSessionParams, SeedSessionResult, SpawnSpec, SteerParams, TransformBlocksParams,
    TransformBlocksResult, TransformedBlock, pcp_method,
};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::sync::mpsc;

/// Probe the executable itself so a broken install cannot be reported as ready.
pub async fn harness_health(bin: &std::path::Path, ready_message: &str) -> PluginHealth {
    let probe = tokio::process::Command::new(bin)
        .arg("--version")
        .stdin(std::process::Stdio::null())
        .kill_on_drop(true)
        .output();
    let result = tokio::time::timeout(std::time::Duration::from_secs(5), probe).await;
    let version = result.ok().and_then(Result::ok)
        .filter(|out| out.status.success())
        .map(|out| String::from_utf8_lossy(&out.stdout).trim().to_owned())
        .filter(|text| !text.is_empty());
    let ready = version.is_some();
    PluginHealth {
        ready,
        harness_installed: true,
        harness_version: version,
        harness_path: Some(bin.display().to_string()),
        message: Some(if ready {
            ready_message.to_owned()
        } else {
            format!("{} failed its --version check", bin.display())
        }),
        cache_ttl_secs: Some(if ready { 60 } else { 10 }),
    }
}

/// Trait implemented by every out-of-process Omni plugin.
#[async_trait]
pub trait PluginHandler: Send + Sync {
    /// Report whether the underlying harness binary is installed and healthy.
    async fn health(&self) -> Result<PluginHealth, RpcError>;

    /// Optionally install/update the underlying harness binary.
    async fn install_harness(&self) -> Result<Value, RpcError> {
        Err(RpcError::method_not_found(pcp_method::INSTALL_HARNESS))
    }

    /// Advertise custom schema-driven plugin or account actions rendered by the dashboard/CLI.
    async fn actions(&self) -> Result<Vec<PluginActionDescriptor>, RpcError> {
        Ok(vec![])
    }

    /// Execute one custom action advertised by [`actions`](Self::actions).
    async fn run_action(&self, params: RunActionParams) -> Result<RunActionResult, RpcError> {
        Err(RpcError::invalid_params(format!(
            "unknown plugin action `{}`",
            params.action_id
        )))
    }

    /// Advertise all auth slots & methods supported by this plugin.
    async fn auth_methods(&self) -> Result<Vec<AuthMethodDescriptor>, RpcError>;

    /// Check auth status for an isolated `account_dir`.
    async fn auth_status(&self, params: AccountDirParams) -> Result<AccountAuthReport, RpcError>;

    /// Start an interactive schema-driven auth flow for one slot + method.
    async fn auth_start(&self, params: AuthStartParams) -> Result<AuthStep, RpcError>;

    /// Submit inputs/completion for an active auth step.
    async fn auth_submit(&self, params: AuthSubmitParams) -> Result<AuthStep, RpcError>;

    /// Clear credentials for one slot (or all slots) in `account_dir`.
    async fn auth_logout(&self, params: AuthLogoutParams) -> Result<Value, RpcError> {
        let _ = params;
        Ok(json!({ "ok": true }))
    }

    /// Return normalized usage/quota meters for this account.
    async fn limits_get(&self, params: AccountDirParams) -> Result<LimitsGetResult, RpcError>;

    /// Return available models (and optional efforts/capabilities) for this account.
    async fn models_list(&self, params: AccountDirParams) -> Result<ModelsListResult, RpcError>;

    /// Prepare isolated runtime config/env and return the ACP harness `SpawnSpec`.
    async fn prepare_spawn(&self, params: PrepareSpawnParams) -> Result<SpawnSpec, RpcError>;

    /// Optional per-block transform hook invoked by Omni's transformation pipeline.
    /// Defaults to `Fallback` for every block so Omni applies its canonical stripper.
    async fn transform_blocks(
        &self,
        params: TransformBlocksParams,
    ) -> Result<TransformBlocksResult, RpcError> {
        Ok(TransformBlocksResult {
            items: params
                .items
                .iter()
                .map(|_| TransformedBlock::Fallback)
                .collect(),
        })
    }

    /// Optional native session seeder. Defaults to `Preamble` fallback.
    async fn seed_session(
        &self,
        _params: SeedSessionParams,
    ) -> Result<SeedSessionResult, RpcError> {
        Ok(SeedSessionResult::Preamble {
            custom_preamble: None,
        })
    }

    /// Delete a native session that Omni does not use any more, and those in `also`. Omni has
    /// everything in it, so without this every one stays on the disk for good. The answer is a
    /// `DiscardSessionResult`: put every ID that is gone in `all`, and take 10 seconds at most. Omni
    /// asks for the rest again. If `[storage]` in `plugin.toml` names the files of a conversation,
    /// Omni deletes those that are still there, so many plugins do not need this.
    async fn discard_session(&self, _params: DiscardSessionParams) -> Result<Value, RpcError> {
        Err(RpcError::method_not_found(pcp_method::DISCARD))
    }

    /// Optional native mid-turn steer hook outside standard ACP.
    async fn steer(&self, _params: SteerParams) -> Result<Value, RpcError> {
        Err(RpcError::method_not_found(pcp_method::STEER))
    }
}

fn parse_params<T: DeserializeOwned>(params: Option<Value>) -> Result<T, RpcError> {
    let value = params.unwrap_or(Value::Null);
    serde_json::from_value(value).map_err(|e| RpcError::invalid_params(e.to_string()))
}

fn to_value<T: serde::Serialize>(value: T) -> Result<Value, RpcError> {
    serde_json::to_value(value).map_err(|e| RpcError::internal(e.to_string()))
}

/// Dispatch one JSON-RPC request against a [`PluginHandler`].
pub async fn dispatch_request<H: PluginHandler>(
    handler: &H,
    method: &str,
    params: Option<Value>,
) -> Result<Value, RpcError> {
    dispatch_request_with_start(handler, method, params, None).await
}

async fn dispatch_request_with_start<H: PluginHandler>(
    handler: &H,
    method: &str,
    params: Option<Value>,
    started_at: Option<Instant>,
) -> Result<Value, RpcError> {
    match method {
        pcp_method::PING => to_value(PluginPong {
            pong: true,
            uptime_secs: started_at.map(|t| t.elapsed().as_secs()).unwrap_or(0),
        }),
        pcp_method::HEALTH => to_value(handler.health().await?),
        pcp_method::INSTALL_HARNESS => handler.install_harness().await,
        pcp_method::ACTIONS => to_value(PluginActionsResult {
            actions: handler.actions().await?,
        }),
        pcp_method::RUN_ACTION => to_value(handler.run_action(parse_params(params)?).await?),
        pcp_method::AUTH_METHODS => to_value(AuthMethodsResult {
            methods: handler.auth_methods().await?,
        }),
        pcp_method::AUTH_STATUS => to_value(handler.auth_status(parse_params(params)?).await?),
        pcp_method::AUTH_START => to_value(handler.auth_start(parse_params(params)?).await?),
        pcp_method::AUTH_SUBMIT => to_value(handler.auth_submit(parse_params(params)?).await?),
        pcp_method::AUTH_LOGOUT => handler.auth_logout(parse_params(params)?).await,
        pcp_method::LIMITS_GET => to_value(handler.limits_get(parse_params(params)?).await?),
        pcp_method::MODELS_LIST => to_value(handler.models_list(parse_params(params)?).await?),
        pcp_method::PREPARE_SPAWN => {
            to_value(handler.prepare_spawn(parse_params(params)?).await?)
        }
        pcp_method::TRANSFORM_BLOCKS => {
            to_value(handler.transform_blocks(parse_params(params)?).await?)
        }
        pcp_method::SEED => to_value(handler.seed_session(parse_params(params)?).await?),
        pcp_method::DISCARD => handler.discard_session(parse_params(params)?).await,
        pcp_method::STEER => handler.steer(parse_params(params)?).await,
        _ => Err(RpcError::method_not_found(method)),
    }
}

/// Run the Plugin Control Protocol JSON-RPC 2.0 loop over stdin/stdout until EOF.
/// Requests are dispatched concurrently so slow CLI operations never block status or polls.
pub async fn serve_stdio<H: PluginHandler + 'static>(handler: H) -> std::io::Result<()> {
    let handler = Arc::new(handler);
    let started_at = Instant::now();
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    let mut stdout = tokio::io::stdout();
    let writer = tokio::spawn(async move {
        while let Some(encoded) = rx.recv().await {
            if stdout.write_all(encoded.as_bytes()).await.is_err() {
                break;
            }
            if stdout.write_all(b"\n").await.is_err() {
                break;
            }
            if stdout.flush().await.is_err() {
                break;
            }
        }
    });

    let stdin = tokio::io::stdin();
    let mut lines = BufReader::new(stdin).lines();

    while let Some(line) = lines.next_line().await? {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        match RpcMessage::parse_line(trimmed) {
            Ok(RpcMessage::Request(req)) => {
                let h = Arc::clone(&handler);
                let out = tx.clone();
                tokio::spawn(async move {
                    let response = match dispatch_request_with_start(
                        h.as_ref(),
                        &req.method,
                        req.params,
                        Some(started_at),
                    )
                    .await
                    {
                        Ok(result) => RpcResponse::ok(req.id, result),
                        Err(err) => RpcResponse::err(req.id, err),
                    };
                    let encoded = serde_json::to_string(&response).unwrap_or_else(|e| {
                        serde_json::to_string(&RpcResponse::err(
                            response.id,
                            RpcError::internal(e.to_string()),
                        ))
                        .unwrap()
                    });
                    let _ = out.send(encoded);
                });
            }
            Ok(RpcMessage::Notification(_)) | Ok(RpcMessage::Response(_)) => continue,
            Err(err) => {
                let response = RpcResponse::err(
                    0i64.into(),
                    RpcError::new(RpcError::PARSE_ERROR, err.to_string()),
                );
                if let Ok(encoded) = serde_json::to_string(&response) {
                    let _ = tx.send(encoded);
                }
            }
        }
    }

    drop(tx);
    let _ = writer.await;
    Ok(())
}

#[cfg(all(test, unix))]
mod health_tests {
    use super::harness_health;
    use std::path::Path;

    #[tokio::test]
    async fn failed_version_probe_is_not_ready() {
        let health = harness_health(Path::new("/bin/false"), "ready").await;
        assert!(!health.ready);
        assert!(health.harness_version.is_none());
        assert!(health.message.unwrap().contains("--version"));
    }
}
