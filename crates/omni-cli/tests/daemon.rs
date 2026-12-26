//! The real `omni` program: other websites are refused, and the command line keeps working.

use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::Duration;

fn omni(home: &Path) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_omni"));
    command
        .env("OMNI_HOME", home)
        .env("OMNI_SKIP_SHELL_ENV", "1")
        .env_remove("SILICON_HOME");
    command
}

struct Daemon(Child);

impl Drop for Daemon {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// Starts the daemon and returns it with the dashboard's key.
async fn start(home: &Path, port: u16) -> (Daemon, String) {
    let daemon = Daemon(
        omni(home)
            .args(["daemon", "--port", &port.to_string()])
            .stderr(Stdio::null())
            .spawn()
            .unwrap(),
    );
    for _ in 0..200 {
        if let Ok(response) = reqwest::get(format!("http://127.0.0.1:{port}/acp/token")).await {
            return (daemon, response.text().await.unwrap());
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("the daemon did not start");
}

#[tokio::test]
async fn the_daemon_refuses_websites_and_serves_the_command_line() {
    let home = tempfile::tempdir().unwrap();
    let port = std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    let (daemon, first_key) = start(home.path(), port).await;

    let http = reqwest::Client::new();
    for path in ["/", "/acp", "/acp/token"] {
        let request = http.get(format!("http://127.0.0.1:{port}{path}"));
        let response = request
            .header("origin", "https://evil.example")
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 403, "{path}");
    }

    // `omni acp` is how agent apps connect. It uses the private socket and needs no key.
    let mut acp = omni(home.path())
        .arg("acp")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let request = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":1,"clientCapabilities":{}}}"#;
    writeln!(acp.stdin.as_mut().unwrap(), "{request}").unwrap();
    let mut answer = String::new();
    BufReader::new(acp.stdout.take().unwrap())
        .read_line(&mut answer)
        .unwrap();
    assert!(answer.contains("agentInfo"), "{answer}");
    let _ = acp.kill();
    let _ = acp.wait();

    for args in [
        ["session", "list"],
        ["account", "list"],
        ["plugin", "list"],
        ["route", "show"],
    ] {
        let output = omni(home.path()).args(args).output().unwrap();
        assert!(
            output.status.success(),
            "{args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
    }

    drop(daemon);
    let (_daemon, second_key) = start(home.path(), port).await;
    assert_ne!(first_key, second_key, "every start makes a new key");
}
