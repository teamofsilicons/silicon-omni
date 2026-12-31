//! What Omni keeps, in the whole engine: provider conversations that nobody uses go, old parts of
//! sessions shrink, archived sessions and deleted ones leave nothing behind.

use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use omni_core::acp_server::AcpConnection;
use omni_core::conductor::SessionConductor;
use omni_core::storage::janitor::{CleanOptions, Round, StorageState};
use omni_core::storage::layout::size_of;
use omni_core::{OmniEngine, OmniPaths};
use omni_protocol::{AcpContentBlock, AuthStep, Block, Event, EventPayload, SessionMeta, ToolKind, ToolStatus};
use serde_json::{Value, json};
use tokio::sync::mpsc;

mod common;

const NOW: CleanOptions = CleanOptions { dry_run: false, exact: true, past: false };
const LOOK: CleanOptions = CleanOptions { dry_run: true, exact: true, past: false };

struct Lab {
    tmp: tempfile::TempDir,
    engine: Arc<OmniEngine>,
}

impl Lab {
    /// `layout` is what the plugin says about its files.
    async fn new(layout: &str) -> Self {
        let tmp = tempfile::tempdir().unwrap();
        let engine = OmniEngine::open(OmniPaths::new(tmp.path().join("home"))).unwrap();
        let pkg = common::stage_mock_plugin_dir(tmp.path());
        let manifest = fs::read_to_string(pkg.join("plugin.toml")).unwrap() + layout;
        fs::write(pkg.join("plugin.toml"), manifest).unwrap();
        engine.install_plugin(pkg.to_str().unwrap()).await.unwrap();
        for id in ["a", "b"] {
            engine.create_account(id.into(), "mock".into(), None).unwrap();
            let step = engine.auth_start(id, "primary".into(), "api_key".into()).await.unwrap();
            let AuthStep::Form { step_id, .. } = step else { panic!("expected form") };
            engine.auth_submit(id, step_id, json!({ "api_key": "sk-test" })).await.unwrap();
        }
        Self { tmp, engine }
    }

    async fn rpc(&self, method: &str, params: Value) -> Result<Value, String> {
        let (tx, mut rx) = mpsc::unbounded_channel::<String>();
        let conn = AcpConnection::new(Arc::clone(&self.engine), tx);
        conn.handle_line(json!({"jsonrpc":"2.0","id":1,"method":method,"params":params}).to_string());
        loop {
            let msg: Value = serde_json::from_str(&rx.recv().await.unwrap()).unwrap();
            if msg["id"] == 1 {
                return match msg.get("error") {
                    Some(err) => Err(err["message"].as_str().unwrap().to_owned()),
                    None => Ok(msg["result"].clone()),
                };
            }
        }
    }

    async fn session(&self, storage: Value) -> Arc<SessionConductor> {
        let res = self
            .rpc("session/new", json!({
                "cwd": self.tmp.path(), "mcpServers": [],
                "_meta": { "omni": { "model": "a/mock-smart", "storage": storage } }
            }))
            .await
            .unwrap();
        self.engine.load_session(res["sessionId"].as_str().unwrap()).await.unwrap()
    }

    fn chats(&self, account: &str) -> Vec<String> {
        let dir = self.engine.registry.account_dir(account).join("sessions");
        let mut names: Vec<_> = fs::read_dir(dir)
            .into_iter()
            .flatten()
            .map(|e| e.unwrap().file_name().into_string().unwrap().trim_end_matches(".json").to_owned())
            .collect();
        names.sort();
        names
    }

    fn write(&self, account: &str, name: &str, text: &str, age: Duration) -> PathBuf {
        let path = self.engine.registry.account_dir(account).join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, text).unwrap();
        fs::File::open(&path).unwrap().set_modified(SystemTime::now() - age).unwrap();
        path
    }

    /// Everything this session has done moves into the past.
    fn age(&self, id: &str, days: i64) {
        let store = &self.engine.store;
        let path = store.paths().session_log(id);
        let events = store.read_events(id, None).unwrap();
        let mut text = String::new();
        for mut event in events {
            event.at = ago(days);
            text += &(serde_json::to_string(&event).unwrap() + "\n");
        }
        fs::write(path, text).unwrap();
        let mut meta = store.load_meta(id).unwrap();
        meta.updated_at = ago(days);
        for binding in meta.bindings.values_mut() {
            binding.updated_at = ago(days);
        }
        store.save_meta(&meta).unwrap();
    }

    fn meta(&self, id: &str) -> SessionMeta {
        self.engine.store.load_meta(id).unwrap()
    }

    /// The same home after a restart, so that no session is open.
    async fn restart(&mut self) {
        self.engine.shutdown().await;
        self.engine = OmniEngine::open(self.engine.paths.clone()).unwrap();
    }

    async fn settled(&self) {
        for _ in 0..500 {
            let copies = self.engine.store.copies.all().unwrap();
            if copies.values().flat_map(|c| c.values()).all(|copy| copy.let_go.is_none()) {
                return;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        panic!("still deleting: {:?}", self.engine.store.copies.all());
    }
}

fn ago(days: i64) -> String {
    (chrono::Utc::now() - chrono::Duration::days(days)).to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

async fn say(session: &SessionConductor, text: &str) {
    session.prompt(vec![AcpContentBlock::Text { text: text.into() }]).await.unwrap();
}

fn words(events: &[Event]) -> String {
    serde_json::to_string(&events.iter().map(|e| &e.payload).collect::<Vec<_>>()).unwrap()
}

fn native(meta: &SessionMeta) -> String {
    meta.bindings["a"].native_session_id.clone()
}

/// As if a tool had run in this session.
fn add_tool(lab: &Lab, id: &str) {
    let mut meta = lab.engine.store.open_session(id).unwrap();
    let payloads = [
        EventPayload::ToolCall {
            call_id: "c".into(), name: "bash".into(), kind: ToolKind::Execute, input: json!({"command": "ls"}), locations: vec![],
        },
        EventPayload::ToolResult {
            call_id: "c".into(), name: "bash".into(), status: ToolStatus::Completed,
            output: vec![Block::text("much ".repeat(20_000))], diff: None, is_error: false,
        },
    ];
    for payload in payloads {
        lab.engine.store.append_event(&Event::new(meta.next_seq, 0, id, payload)).unwrap();
        meta.next_seq += 1;
    }
    lab.engine.store.save_meta(&meta).unwrap();
}

#[tokio::test]
async fn an_update_cleans_up_what_older_versions_left() {
    let mut lab = Lab::new("\n[storage]\nconversations = [\"sessions/{id}.json\"]\nlogs = [\"log/*\"]\n").await;
    let old = lab.session(Value::Null).await;
    say(&old, "remember the blue door").await;
    let (old_id, first) = (old.session_id(), native(&old.meta_snapshot().await));
    let new = lab.session(Value::Null).await;
    say(&new, "today").await;
    let (new_id, fresh) = (new.session_id(), native(&new.meta_snapshot().await));
    drop((old, new));
    lab.restart().await;
    // Three copies that failed tries have left. Only the log of the session still names them.
    let mut meta = lab.engine.store.open_session(&old_id).unwrap();
    for dead in ["dead1", "dead2", "dead3"] {
        lab.write("a", &format!("sessions/{dead}.json"), &"x".repeat(100_000), Duration::from_secs(60));
        let mut event = Event::new(meta.next_seq, 0, &old_id, EventPayload::Meta {
            kind: omni_protocol::MetaKind::SessionBound,
            message: "bound".into(),
            detail: json!({ "nativeSessionId": dead }),
        });
        event = event.with_origin("a", "mock", "m");
        lab.engine.store.append_event(&event).unwrap();
        meta.next_seq += 1;
    }
    lab.engine.store.save_meta(&meta).unwrap();
    add_tool(&lab, &old_id);
    lab.age(&old_id, 20);
    // The list of copies is something older versions did not have.
    fs::remove_file(lab.engine.paths.root.join("provider-copies.json")).unwrap();
    let week = Duration::from_secs(8 * 86_400);
    lab.write("a", "sessions/helper-old.json", "nobody names it", week);
    lab.write("a", "sessions/helper-new.json", "nobody names it", week / 8);
    lab.write("a", "log/old.log", "old", week);
    lab.write("a", "log/new.log", "new", Duration::from_secs(60));

    let before = size_of(&lab.engine.paths.root);
    let dry = lab.engine.clean_storage(LOOK).await;
    assert_eq!(lab.chats("a").len(), 7, "looking changes nothing");
    let round = lab.engine.clean_storage(NOW).await;
    assert_eq!(round.problems, Vec::<String>::new());
    assert_eq!(round.provider_copies, dry.provider_copies);
    assert_eq!(round.sessions, dry.sessions);
    assert_eq!((round.provider_copies.count, round.sessions.count), (5, 1));
    assert!(round.freed_bytes > 390_000, "{round:?}");
    assert!(size_of(&lab.engine.paths.root) + 390_000 < before);

    assert_eq!(lab.chats("a"), ["helper-new".to_owned(), fresh.clone()]);
    assert!(!lab.chats("a").contains(&first));
    let logs = lab.engine.registry.account_dir("a").join("log");
    assert_eq!(fs::read_dir(logs).unwrap().count(), 1);
    let events = lab.engine.read_session_events(&old_id, None).unwrap();
    assert!(words(&events).contains("remember the blue door") && words(&events).contains("1 command"));
    assert!(!words(&events).contains("much much"));

    let replay = lab.engine.load_session(&old_id).await.unwrap().replay_as_acp_updates().unwrap();
    let replay = serde_json::to_value(replay).unwrap().to_string();
    assert!(replay.contains("1 command") && !replay.contains("in_progress"), "{replay}");

    // Both go on: one where it was, the other from Omni's history.
    for (id, native_id) in [(&new_id, Some(&fresh)), (&old_id, None)] {
        let session = lab.engine.load_session(id).await.unwrap();
        say(&session, "HISTORY").await;
        let now = native(&session.meta_snapshot().await);
        assert!(native_id.is_none_or(|before| *before == now));
        let native = fs::read_to_string(lab.engine.registry.account_dir("a").join(format!("sessions/{now}.json"))).unwrap();
        assert_eq!(native.contains("blue door"), native_id.is_none());
        assert!(!native_id.is_none() || native.contains("1 command"), "{native}");
    }
    let state = StorageState::load(&lab.engine.paths);
    assert_eq!(state.freed_so_far, round.freed_bytes);
    assert_eq!(state.last_round, Some(round));
    let idle = lab.engine.clean_storage(CleanOptions::default()).await;
    assert_eq!((idle.freed_bytes, idle.problems.len()), (0, 0), "{idle:?}");
}

#[tokio::test]
async fn a_plugin_that_cannot_delete_is_no_obstacle() {
    // Omni knows the files, and the plugin's own answer is an error because the file is gone.
    let lab = Lab::new("\n[storage]\nconversations = [\"sessions/{id}.json\"]\nattachments = [\"sessions/more/{id}\"]\n").await;
    let session = lab.session(Value::Null).await;
    say(&session, "hello").await;
    let id = native(&session.meta_snapshot().await);
    lab.write("a", &format!("sessions/more/{id}/result.txt"), "long result", Duration::ZERO);
    fs::create_dir_all(lab.tmp.path().join("other")).unwrap();
    session.set_cwd(lab.tmp.path().join("other").display().to_string()).await.unwrap();
    for _ in 0..500 {
        if lab.chats("a") == ["more"] {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert_eq!(lab.chats("a"), ["more"], "the old folder's conversation is gone");
    let more = lab.engine.registry.account_dir("a").join("sessions/more").join(&id);
    assert!(more.exists(), "the history may point to it");
    say(&session, "go on").await;
    lab.rpc("_omni/sessions/delete", json!({ "sessionId": session.session_id(), "everywhere": true })).await.unwrap();
    assert!(!more.exists());
    assert_eq!(lab.chats("a"), ["more"]);
}

#[tokio::test]
async fn deleting_a_session_deletes_it_everywhere_but_not_its_fork() {
    let lab = Lab::new("").await;
    let session = lab.session(Value::Null).await;
    say(&session, "one").await;
    let id = session.session_id();
    lab.rpc("session/set_config_option", json!({ "sessionId": id, "configId": "model", "value": "b/mock-smart" }))
        .await
        .unwrap();
    say(&session, "two").await;
    let fork = lab.rpc("_omni/sessions/fork", json!({ "sessionId": id })).await.unwrap();
    let fork = lab.engine.load_session(fork["sessionId"].as_str().unwrap()).await.unwrap();
    say(&fork, "three").await;
    assert_eq!((lab.chats("a").len(), lab.chats("b").len()), (1, 2));

    let result = lab.rpc("_omni/sessions/delete", json!({ "sessionId": fork.session_id(), "everywhere": true })).await.unwrap();
    assert_eq!(result["notDeleted"], json!([]));
    assert_eq!((lab.chats("a").len(), lab.chats("b").len()), (1, 1), "the first session goes on");

    // Without `everywhere` it is the same, only that nobody waits for it.
    let result = lab.rpc("_omni/sessions/delete", json!({ "sessionId": id })).await.unwrap();
    assert_eq!(result, json!({ "ok": true, "sessionId": id }));
    lab.settled().await;
    assert!(lab.chats("a").is_empty() && lab.chats("b").is_empty());
    assert_eq!(fs::read_dir(lab.engine.paths.sessions_dir()).unwrap().count(), 0);
}

#[tokio::test]
async fn what_a_provider_could_not_delete_is_said_and_tried_again() {
    let lab = Lab::new("").await;
    let session = lab.session(Value::Null).await;
    say(&session, "one").await;
    let meta = session.meta_snapshot().await;
    // Something else is where its file was, so deleting it fails.
    let path = lab.engine.registry.account_dir("a").join(format!("sessions/{}.json", native(&meta)));
    fs::remove_file(&path).unwrap();
    fs::create_dir(&path).unwrap();
    let result = lab.rpc("_omni/sessions/delete", json!({ "sessionId": meta.session_id, "everywhere": true })).await.unwrap();
    assert_eq!(result["notDeleted"], json!([{ "accountId": "a", "pluginId": "mock", "nativeSessionId": native(&meta) }]));
    let copies = lab.engine.store.copies.all().unwrap();
    assert!(copies["a"][&native(&meta)].failed.is_some());
    assert!(!copies["a"][&native(&meta)].can_be_tried(chrono::Utc::now().timestamp_millis()));
    assert!(copies["a"][&native(&meta)].can_be_tried(chrono::Utc::now().timestamp_millis() + 86_400_000));
}

#[tokio::test]
async fn plugins_from_before_this_version_do_as_well() {
    // Such a plugin deletes one at a time, and says that it failed when the file is gone already.
    // Omni either knows its files or asks for one after the other.
    for layout in ["", "\n[storage]\nconversations = [\"sessions/{id}.json\"]\n"] {
        let lab = Lab::new(layout).await;
        lab.write("a", "mock_old_discard", "", Duration::ZERO);
        let session = lab.session(Value::Null).await;
        let copy = |id: &str| (id.to_owned(), omni_core::storage::copies::ProviderCopy {
            plugin_id: "mock".into(), session_id: "gone".into(), cwd: "/".into(), ..Default::default()
        });
        let old = Duration::from_secs(7200);
        for id in ["c1", "c2", "c3", "c4", "c5"] {
            lab.write("a", &format!("sessions/{id}.json"), "{}", old);
        }
        // c0 is not there any more.
        for id in ["c0", "c1", "c2", "c3", "c4", "c5"] {
            lab.engine.store.copies.let_go("a", id, copy(id).1, 0);
        }
        drop(session);
        lab.engine.clean_storage(NOW).await;
        assert_eq!(lab.chats("a"), Vec::<String>::new(), "{layout}");
    }
}

#[tokio::test]
async fn an_archived_session_shrinks_at_once_and_comes_back() {
    let lab = Lab::new("").await;
    let session = lab.session(Value::Null).await;
    say(&session, "the code word is heron").await;
    let id = session.session_id();
    let whole = lab.engine.read_session_events(&id, None).unwrap();

    let result = lab.rpc("_omni/sessions/archive", json!({ "sessionId": id })).await.unwrap();
    assert!(result["storage"]["archivedAt"].is_string());
    assert!(lab.chats("a").is_empty(), "the provider's copy is gone");
    assert!(lab.engine.paths.session_packed(&id).exists());
    assert_eq!(fs::metadata(lab.engine.paths.session_log(&id)).unwrap().len(), 0);
    assert_eq!(lab.engine.read_session_events(&id, None).unwrap(), whole, "packing loses nothing");
    let listed = lab.rpc("_omni/sessions/list", Value::Null).await.unwrap();
    assert_eq!(listed[0]["storage"], result["storage"]);

    let back = lab.rpc("_omni/sessions/unarchive", json!({ "sessionId": id })).await.unwrap();
    assert_eq!(back["storage"], Value::Null);
    let result = lab.rpc("_omni/sessions/archive", json!({ "sessionId": id, "level": "talk" })).await.unwrap();
    assert_eq!(result["storage"]["archiveLevel"], "talk");
    let short = lab.engine.read_session_events(&id, None).unwrap();
    assert!(short.len() < whole.len() && words(&short).contains("heron"));

    // Whoever goes on with it takes it out of the archive.
    say(&session, "HISTORY").await;
    assert_eq!(lab.meta(&id).storage, None);
    let native = fs::read_to_string(
        lab.engine.registry.account_dir("a").join(format!("sessions/{}.json", native(&session.meta_snapshot().await))),
    )
    .unwrap();
    assert!(native.contains("heron"), "{native}");

    let error = lab.rpc("_omni/sessions/archive", json!({ "sessionId": id, "level": "tiny" })).await.unwrap_err();
    assert!(error.contains("unknown storage level"));
    assert!(lab.rpc("_omni/sessions/archive", json!({ "sessionId": "nope" })).await.unwrap_err().contains("not found"));
    lab.rpc("_omni/sessions/archive", json!({ "sessionId": id, "level": "deleted" })).await.unwrap();
    assert!(lab.engine.store.load_meta(&id).is_err());
}

#[tokio::test]
async fn apps_say_what_a_session_is_for() {
    let mut lab = Lab::new("").await;
    let mut ids = vec![];
    for storage in [
        json!({ "role": "job" }),
        json!({ "role": "subagent", "pin": true }),
        json!({ "profile": "complete" }),
        Value::Null,
    ] {
        let session = lab.session(storage).await;
        say(&session, "work").await;
        ids.push(session.session_id());
    }
    lab.restart().await;
    for id in &ids {
        lab.age(id, 8);
    }
    let round = lab.engine.clean_storage(NOW).await;
    assert_eq!(round.deleted_sessions.count, 1, "{round:?}");
    assert!(lab.engine.store.load_meta(&ids[0]).is_err(), "a job is over after a week");
    let packed = |id: &str| lab.engine.paths.session_packed(id).exists();
    assert!(!packed(&ids[1]) && packed(&ids[2]) && packed(&ids[3]));
    let count = |id: &str| lab.engine.read_session_events(id, None).unwrap().len();
    assert_eq!(count(&ids[1]), count(&ids[2]), "complete loses nothing");
    assert!(count(&ids[3]) < count(&ids[2]));
    lab.settled().await;
    assert_eq!(lab.chats("a").len(), 2, "pinned and complete keep the provider's copy");

    lab.rpc("_omni/sessions/storage", json!({ "sessionId": ids[1], "storage": { "pin": false, "role": "job" } }))
        .await
        .unwrap();
    lab.engine.clean_storage(NOW).await;
    assert!(lab.engine.store.load_meta(&ids[1]).is_err());
    for wrong in [json!({ "role": "boss" }), json!({ "profile": "tiny" }), json!({ "pinned": true })] {
        let params = json!({ "sessionId": ids[2], "storage": wrong });
        assert!(lab.rpc("_omni/sessions/storage", params).await.is_err(), "{wrong}");
        let params = json!({ "cwd": "/", "mcpServers": [], "_meta": { "omni": { "model": "a/mock-smart", "storage": wrong } } });
        assert!(lab.rpc("session/new", params).await.is_err(), "{wrong}");
    }
}

#[tokio::test]
async fn settings_decide_and_a_mistake_in_them_cuts_nothing() {
    let mut lab = Lab::new("").await;
    let session = lab.session(Value::Null).await;
    say(&session, "work").await;
    let id = session.session_id();
    drop(session);
    lab.restart().await;
    add_tool(&lab, &id);
    lab.age(&id, 20);
    let whole = lab.engine.read_session_events(&id, None).unwrap();
    let file = lab.engine.paths.root.join("storage.toml");

    fs::write(&file, "profile = \"agnet\"").unwrap();
    let round: Round = lab.engine.clean_storage(NOW).await;
    assert!(round.problems[0].contains("unknown storage profile `agnet`"), "{round:?}");
    assert_eq!(lab.engine.read_session_events(&id, None).unwrap(), whole);
    assert_eq!(lab.chats("a").len(), 1);
    let report = lab.rpc("_omni/storage/get", Value::Null).await.unwrap();
    assert!(report["problem"].as_str().unwrap().contains("cuts nothing"));
    // Neither in a session that has a profile of its own.
    lab.rpc("_omni/sessions/storage", json!({ "sessionId": id, "storage": { "profile": "ephemeral" } })).await.unwrap();
    lab.engine.clean_storage(NOW).await;
    assert_eq!(lab.engine.read_session_events(&id, None).unwrap(), whole);
    lab.rpc("_omni/sessions/storage", json!({ "sessionId": id, "storage": { "profile": "" } })).await.unwrap();

    // The past stays as it is, unless somebody asks for it.
    let report = lab.rpc("_omni/storage/set", json!({ "config": { "apply_to_past": false } })).await.unwrap();
    assert_eq!((&report["profile"], &report["problem"]), (&json!("agent"), &Value::Null));
    assert_eq!(report["profiles"].as_array().unwrap().len(), 4);
    lab.engine.clean_storage(NOW).await;
    assert_eq!(lab.engine.read_session_events(&id, None).unwrap(), whole);
    let round = lab.rpc("_omni/storage/apply", json!({ "past": true, "dryRun": true })).await.unwrap();
    assert_eq!(round["sessions"]["count"], 1);
    lab.rpc("_omni/storage/apply", json!({ "past": true })).await.unwrap();
    assert!(lab.engine.read_session_events(&id, None).unwrap().len() < whole.len());

    assert!(lab.rpc("_omni/storage/set", json!({ "config": { "profile": "tiny" } })).await.is_err());
    let unpacked = lab.rpc("_omni/storage/unpack", Value::Null).await.unwrap();
    assert_eq!(unpacked["unpacked"], 1);
    assert!(!lab.engine.paths.session_packed(&id).exists());
}

#[tokio::test]
async fn two_processes_can_go_on_with_the_same_session() {
    let lab = Lab::new("").await;
    let here = lab.session(Value::Null).await;
    say(&here, "one here").await;
    let id = here.session_id();
    // Such as `omni acp --standalone` next to the daemon.
    let other = OmniEngine::open(lab.engine.paths.clone()).unwrap();
    let there = other.load_session(&id).await.unwrap();
    say(&there, "two there").await;
    say(&there, "three there").await;
    let used = native(&there.meta_snapshot().await);

    // This one does not know about it yet, so it leaves the session and its conversations alone.
    fs::write(lab.engine.paths.root.join("storage.toml"), "[history]\npacked_after = \"0\"\n[provider_copies]\nkeep = \"0\"\n").unwrap();
    lab.engine.clean_storage(NOW).await;
    assert!(lab.chats("a").contains(&used), "{:?}", lab.chats("a"));
    assert!(!lab.engine.paths.session_packed(&id).exists());

    // The other one packs everything. What is said here afterwards still comes behind it.
    other.clean_storage(NOW).await;
    assert!(lab.engine.paths.session_packed(&id).exists());
    here.set_title(Some("a new title".into())).await.unwrap();
    say(&here, "four here").await;
    say(&there, "five there").await;
    lab.engine.clean_storage(NOW).await;
    other.clean_storage(NOW).await;
    let events = lab.engine.read_session_events(&id, None).unwrap();
    assert!(events.windows(2).all(|two| two[0].seq < two[1].seq));
    let said = words(&events);
    let at: Vec<_> = ["one here", "two there", "three there", "four here", "five there"]
        .iter()
        .map(|text| said.find(text).unwrap_or_else(|| panic!("`{text}` is gone: {said}")))
        .collect();
    assert!(at.is_sorted());
    assert_eq!(lab.meta(&id).title.as_deref(), Some("a new title"));
    other.shutdown().await;
}

#[tokio::test]
async fn what_an_unreadable_session_names_is_not_deleted() {
    let lab = Lab::new("\n[storage]\nconversations = [\"sessions/{id}.json\"]\n").await;
    let week = Duration::from_secs(8 * 86_400);
    for id in ["in-meta", "in-log", "nobody"] {
        lab.write("a", &format!("sessions/{id}.json"), "x", week);
    }
    let sessions = lab.engine.paths.sessions_dir();
    fs::create_dir_all(&sessions).unwrap();
    fs::write(sessions.join("newer.meta.json"), "{\"bindings\": \"in-meta\", \"cwd\": 7}").unwrap();
    fs::write(sessions.join("newer.jsonl"), "{\"native\": \"in-log\"}\n").unwrap();
    lab.engine.clean_storage(NOW).await;
    assert_eq!(lab.chats("a"), ["in-log", "in-meta"]);
}

#[tokio::test]
async fn a_limit_for_everything_cuts_sooner() {
    let mut lab = Lab::new("").await;
    let session = lab.session(Value::Null).await;
    say(&session, "work").await;
    let id = session.session_id();
    drop(session);
    lab.restart().await;
    add_tool(&lab, &id);
    let store = &lab.engine.store;
    // Three hours old: not due for a day.
    let mut text = String::new();
    for mut event in store.read_events(&id, None).unwrap() {
        event.at = (chrono::Utc::now() - chrono::Duration::hours(3)).to_rfc3339();
        text += &(serde_json::to_string(&event).unwrap() + "\n");
    }
    fs::write(store.paths().session_log(&id), text).unwrap();
    let mut meta = lab.meta(&id);
    meta.bindings.clear();
    store.save_meta(&meta).unwrap();

    let round = lab.engine.clean_storage(NOW).await;
    assert_eq!(round.sessions.count, 0);
    fs::write(lab.engine.paths.root.join("storage.toml"), "max_total = \"150KB\"").unwrap();
    let round = lab.engine.clean_storage(NOW).await;
    assert!(round.sessions.bytes > 90_000, "{round:?}");
    fs::write(lab.engine.paths.root.join("storage.toml"), "max_total = \"1KB\"").unwrap();
    let round = lab.engine.clean_storage(NOW).await;
    assert!(round.problems[0].contains("still over max_total"), "{round:?}");
}
