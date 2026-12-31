//! The real `omni` program: other websites are refused, and the command line keeps working.

use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::UnixStream;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::Duration;

use serde_json::{Value, json};

fn omni(home: &Path) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_omni"));
    command
        .env("OMNI_HOME", home)
        .env("OMNI_SKIP_SHELL_ENV", "1")
        .env_remove("SILICON_HOME");
    command
}

#[path = "../../omni-core/tests/common/mod.rs"]
mod common;

/// A daemon with the mock agent and one signed-in account `m`, and a connection to it.
struct Lab {
    home: tempfile::TempDir,
    daemon: Daemon,
    to: UnixStream,
    from: BufReader<UnixStream>,
}

impl Lab {
    fn new() -> Self {
        let home = tempfile::tempdir().unwrap();
        let plugin = common::stage_mock_plugin_dir(home.path());
        for args in [
            vec!["plugin", "install", plugin.to_str().unwrap()],
            vec!["account", "create", "m", "--plugin", "mock"],
        ] {
            let output = omni(home.path()).args(&args).output().unwrap();
            assert!(output.status.success(), "{args:?}: {}", String::from_utf8_lossy(&output.stderr));
        }
        let (daemon, to, from) = Self::connect(home.path());
        let mut lab = Self { home, daemon, to, from };
        let step = lab.call("_omni/auth/start", json!({ "accountId": "m", "slot": "mock", "methodId": "api_key" }));
        lab.call("_omni/auth/submit", json!({
            "accountId": "m", "stepId": step["step_id"], "payload": { "api_key": "made-up" }
        }));
        lab
    }

    fn connect(home: &Path) -> (Daemon, UnixStream, BufReader<UnixStream>) {
        let daemon = Daemon(
            omni(home).args(["daemon", "--no-dashboard"]).stderr(Stdio::null()).spawn().unwrap(),
        );
        for _ in 0..200 {
            if let Ok(to) = UnixStream::connect(home.join("omni.sock")) {
                to.set_read_timeout(Some(Duration::from_secs(20))).unwrap();
                let from = BufReader::new(to.try_clone().unwrap());
                return (daemon, to, from);
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        panic!("the daemon did not start");
    }

    fn send(&mut self, method: &str, params: Value) {
        writeln!(self.to, "{}", json!({ "jsonrpc": "2.0", "id": method, "method": method, "params": params })).unwrap();
    }

    fn call(&mut self, method: &str, params: Value) -> Value {
        self.send(method, params);
        loop {
            let mut line = String::new();
            assert!(self.from.read_line(&mut line).unwrap() > 0, "{method}: no answer");
            let message: Value = serde_json::from_str(&line).unwrap();
            if message["id"] == method {
                assert!(message.get("error").is_none(), "{method}: {message}");
                return message["result"].clone();
            }
        }
    }

    /// A session with a running turn that says a word every tenth of a second.
    fn work(&mut self, words: u32) -> String {
        let session = self.call("session/new", json!({
            "cwd": self.home.path(), "mcpServers": [], "_meta": { "omni": { "model": "m/mock-smart" } }
        }))["sessionId"].as_str().unwrap().to_owned();
        self.send("session/prompt", json!({
            "sessionId": session, "prompt": [{ "type": "text", "text": format!("work:{words}") }]
        }));
        session
    }

    fn log(&self, session: &str) -> String {
        std::fs::read_to_string(self.home.path().join(format!("sessions/{session}.jsonl"))).unwrap()
    }
}

#[test]
fn a_turn_cut_off_by_a_crash_keeps_what_it_had() {
    let mut lab = Lab::new();
    let session = lab.work(200);
    std::thread::sleep(Duration::from_millis(4500));
    lab.daemon.0.kill().unwrap();
    lab.daemon.0.wait().unwrap();
    std::fs::remove_file(lab.home.path().join("omni.sock")).unwrap();
    assert!(!lab.log(&session).contains("word1 "));

    (lab.daemon, lab.to, lab.from) = Lab::connect(lab.home.path());
    let log = lab.log(&session);
    assert!(log.contains("word1 ") && log.contains("word20 "), "{log}");
    assert!(log.contains("stopped before this turn ended"), "{log}");

    // The conversation goes on, and the agent hears what was cut off.
    lab.call("session/load", json!({ "sessionId": session, "cwd": lab.home.path(), "mcpServers": [] }));
    lab.call("session/prompt", json!({ "sessionId": session, "prompt": [{ "type": "text", "text": "go on" }] }));
    let log = lab.log(&session);
    assert!(log.contains("end_turn"), "{log}");
    assert!(log.lines().rev().take(3).any(|line| line.contains("word20 ")), "{log}");
    assert_eq!(std::fs::read_dir(lab.home.path().join("turns")).unwrap().count(), 0);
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

/// `omni` with these arguments, and what it prints.
fn says(home: &Path, args: &[&str]) -> String {
    let output = omni(home).args(args).output().unwrap();
    assert!(output.status.success(), "{args:?}: {}", String::from_utf8_lossy(&output.stderr));
    String::from_utf8(output.stdout).unwrap()
}

#[test]
fn storage_commands_work_with_and_without_the_daemon() {
    let mut lab = Lab::new();
    let new = json!({ "cwd": lab.home.path(), "mcpServers": [], "_meta": { "omni": { "model": "m/mock-smart" } } });
    let ids: Vec<String> = (0..2)
        .map(|_| {
            let id = lab.call("session/new", new.clone())["sessionId"].as_str().unwrap().to_owned();
            lab.call("session/prompt", json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "hello" }] }));
            id
        })
        .collect();
    let home = lab.home.path().to_owned();
    let chats = || std::fs::read_dir(home.join("accounts/m/sessions")).unwrap().count();
    assert_eq!(chats(), 2);
    assert!(says(&home, &["storage"]).contains("Profile: agent"));
    assert!(says(&home, &["session", "archive", &ids[0]]).contains("Archived session"));
    assert_eq!(chats(), 1);
    let listed = lab.call("_omni/sessions/list", json!({}));
    let archived = listed.as_array().unwrap().iter().find(|s| s["sessionId"] == ids[0].as_str()).unwrap();
    assert!(archived["storage"]["archivedAt"].is_string(), "the running Omni knows it: {archived}");
    let round: Value = serde_json::from_str(&says(&home, &["storage", "apply", "--dry-run", "--json"])).unwrap();
    assert_eq!((&round["dryRun"], &round["problems"]), (&json!(true), &json!([])));

    drop(lab.daemon);
    assert!(says(&home, &["storage", "unpack"]).contains("Unpacked sessions: 1."));
    assert!(says(&home, &["session", "unarchive", &ids[0]]).contains("no longer archived"));
    assert_eq!(says(&home, &["session", "delete", &ids[1]]), format!("Deleted session `{}`\n", ids[1]));
    assert_eq!(chats(), 0);
    assert!(says(&home, &["storage", "use", "editor"]).contains("now uses `editor`"));
    let profiles = says(&home, &["storage", "profiles"]);
    assert!(profiles.contains("editor  (in use)") && profiles.contains("4 GB where `complete` needs 100 GB"));
    assert!(says(&home, &["storage", "apply"]).starts_with("Freed "));
    let wrong = omni(&home).args(["storage", "use", "tiny"]).output().unwrap();
    assert!(!wrong.status.success() && String::from_utf8_lossy(&wrong.stderr).contains("unknown storage profile"));
}
