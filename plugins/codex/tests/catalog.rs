#![cfg(unix)]

use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::PermissionsExt;
use std::process::{Command, Stdio};

use serde_json::{Value, json};

#[test]
fn paginates_deduplicates_and_falls_back_within_each_account() {
    let dir = tempfile::tempdir().unwrap();
    let bin = dir.path().join("codex");
    fs::write(&bin, r#"#!/bin/sh
set -eu
read -r init
echo '{"id":1,"result":{}}'
read -r initialized
read -r list
case "$list" in *model/list*includeHidden*true*) ;; *) exit 1 ;; esac
echo '{"method":"notification"}'
echo '{"id":2,"result":{"data":[{"id":"gpt-6.2-astra"}],"nextCursor":"page-2"}}'
read -r next
case "$next" in *page-2*) ;; *) exit 1 ;; esac
if [ -f "$CODEX_HOME/fail" ]; then
    echo '{"id":3,"error":{"message":"offline"}}'
else
    echo '{"id":3,"result":{"data":[{"id":"gpt-6.2-astra"},{"model":"gpt-6.3-astra","hidden":true,"supportedReasoningEfforts":[{"reasoningEffort":"max"}]}]}}'
fi
"#).unwrap();
    fs::set_permissions(&bin, fs::Permissions::from_mode(0o755)).unwrap();
    let mut plugin = Command::new(env!("CARGO_BIN_EXE_omni-plugin-codex"))
        .env("PATH", dir.path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut stdin = plugin.stdin.take().unwrap();
    let mut lines = BufReader::new(plugin.stdout.take().unwrap()).lines();
    let mut call = |method: &str, params: Value| {
        let request = json!({"id":1,"jsonrpc":"2.0","method":method,"params":params});
        writeln!(stdin, "{request}").unwrap();
        let response: Value = serde_json::from_str(&lines.next().unwrap().unwrap()).unwrap();
        assert!(response.get("error").is_none(), "{response}");
        response["result"].clone()
    };

    let a = dir.path().join("a");
    let b = dir.path().join("b");
    fs::create_dir(&a).unwrap();
    fs::create_dir(&b).unwrap();
    let live = call("models/list", json!({"accountDir":a}));
    assert_eq!(live["models"].as_array().unwrap().len(), 2);
    assert_eq!(live["models"][1]["id"], "gpt-6.3-astra");
    let spawn = call(
        "session/prepare_spawn",
        json!({
            "accountDir":a, "accountId":"a", "sessionId":"test", "cwd":a,
            "model":"gpt-6.3-astra", "effort":"max"
        }),
    );
    assert_eq!(spawn["acpEffortValue"], "max");

    fs::write(a.join("fail"), "").unwrap();
    let retry = call("models/list", json!({"accountDir":a, "force":true}));
    assert_eq!(retry["cacheTtlSecs"], 30);
    assert_eq!(retry["models"], live["models"]);

    fs::write(b.join("fail"), "").unwrap();
    fs::write(
        b.join("models_cache.json"),
        r#"{"models":[{"slug":"gpt-6.2-sol"}]}"#,
    )
    .unwrap();
    let other = call("models/list", json!({"accountDir":b}));
    assert_eq!(other["models"].as_array().unwrap().len(), 1);
    assert_eq!(other["models"][0]["id"], "gpt-6.2-sol");
    assert_eq!(other["allowsCustomModels"], true);
    drop(stdin);
    assert!(plugin.wait().unwrap().success());
}
