//! A running session follows its route: changed categories, new or recovered providers and lost
//! provider conversations all take effect on the next prompt, without starting a new session.

use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use base64::Engine as _;
use omni_core::acp_server::AcpConnection;
use omni_core::conductor::SessionConductor;
use omni_core::store::NewSession;
use omni_core::{OmniEngine, OmniPaths};
use omni_protocol::{
    AcpContentBlock, AuthStep, Block, Event, EventPayload, MetaKind, ModelTarget,
    PlanTier, SessionPromptResult,
};
use serde_json::{Value, json};
use tokio::sync::mpsc;

mod common;

struct Lab {
    tmp: tempfile::TempDir,
    engine: Arc<OmniEngine>,
}

impl Lab {
    async fn new(accounts: &[&str]) -> Self {
        let tmp = tempfile::tempdir().unwrap();
        let engine = OmniEngine::open(OmniPaths::new(tmp.path().join("omni-home"))).unwrap();
        let pkg = common::stage_mock_plugin_dir(tmp.path());
        engine.install_plugin(pkg.to_str().unwrap()).await.unwrap();
        let lab = Self { tmp, engine };
        for id in accounts {
            lab.add_account(id).await;
        }
        lab
    }

    async fn add_account(&self, id: &str) {
        self.engine.create_account(id.into(), "mock".into(), None).unwrap();
        self.sign_in(id).await;
    }

    async fn sign_in(&self, id: &str) {
        let step = self.engine.auth_start(id, "primary".into(), "api_key".into()).await.unwrap();
        let AuthStep::Form { step_id, .. } = step else { panic!("expected form") };
        self.engine.auth_submit(id, step_id, json!({ "api_key": "sk-test" })).await.unwrap();
    }

    fn account_file(&self, id: &str, name: &str) -> PathBuf {
        self.engine.registry.account_dir(id).join(name)
    }

    fn set(&self, id: &str, name: &str, value: &str) {
        fs::write(self.account_file(id, name), value).unwrap();
    }

    fn unset(&self, id: &str, name: &str) {
        fs::remove_file(self.account_file(id, name)).unwrap();
    }

    fn category(&self, models: &[&str]) {
        let mut cfg = self.engine.get_routing_config();
        cfg.categories.get_mut("code").unwrap().models = models.iter().map(|m| (*m).into()).collect();
        self.engine.update_routing_config(cfg).unwrap();
    }

    fn tier(&self, account: &str, tier: PlanTier) {
        let mut cfg = self.engine.get_routing_config();
        cfg.account_tier_overrides.insert(account.into(), tier);
        self.engine.update_routing_config(cfg).unwrap();
    }

    async fn rpc(&self, method: &str, params: Value) -> Value {
        let msg = self.call(method, params).await;
        assert!(msg.get("error").is_none(), "{method}: {}", msg["error"]);
        msg["result"].clone()
    }

    async fn call(&self, method: &str, params: Value) -> Value {
        let (tx, mut rx) = mpsc::unbounded_channel::<String>();
        let conn = AcpConnection::new(Arc::clone(&self.engine), tx);
        conn.handle_line(json!({"jsonrpc":"2.0","id":1,"method":method,"params":params}).to_string());
        tokio::time::timeout(Duration::from_secs(15), async {
            loop {
                let msg: Value = serde_json::from_str(&rx.recv().await.unwrap()).unwrap();
                if msg["id"] == 1 {
                    return msg;
                }
            }
        })
        .await
        .unwrap()
    }

    async fn session(&self, models: &[&str], effort: Option<&str>) -> Arc<SessionConductor> {
        let res = self
            .rpc("session/new", json!({
                "cwd": self.tmp.path(), "mcpServers": [],
                "_meta": { "omni": { "models": models, "effort": effort } }
            }))
            .await;
        self.engine.load_session(res["sessionId"].as_str().unwrap()).await.unwrap()
    }

    async fn option(&self, session: &SessionConductor, key: &str, value: &str) {
        self.rpc("session/set_config_option", json!({
            "sessionId": session.session_id(), "configId": key, "value": value
        }))
        .await;
    }

    /// The `account/model` that answered last, and what it said.
    fn last_reply(&self, session: &SessionConductor) -> (String, String) {
        let events = self.engine.read_session_events(&session.session_id(), None).unwrap();
        let ev = events.iter().rev().find(|e| matches!(e.payload, EventPayload::Text { .. })).unwrap();
        let text = serde_json::to_string(&ev.payload).unwrap();
        (format!("{}/{}", ev.account_id.as_deref().unwrap(), ev.model.as_deref().unwrap()), text)
    }

    /// Prompt the session and return the `account/model` that answered, and its reply.
    async fn ask(&self, session: &SessionConductor, text: &str) -> (String, String) {
        say(session, text).await.unwrap();
        self.last_reply(session)
    }

    /// The size of every call that reached this account's model (needs `mock_window`).
    fn calls(&self, id: &str) -> Vec<usize> {
        let noted = fs::read_to_string(self.account_file(id, "mock_calls")).unwrap_or_default();
        noted.lines().map(|size| size.parse().unwrap()).collect()
    }

    /// How many conversations this account's provider keeps on disk, once Omni is done deleting.
    async fn provider_logs(&self, id: &str) -> usize {
        for _ in 0..500 {
            let copies = self.engine.store.copies.all().unwrap();
            if copies.values().flat_map(|c| c.values()).all(|copy| copy.let_go.is_none()) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        fs::read_dir(self.account_file(id, "sessions")).map_or(0, |dir| dir.count())
    }

    /// The errors and shortenings in a session, by what a person reads.
    fn errors(&self, session: &SessionConductor) -> Vec<String> {
        let events = self.engine.read_session_events(&session.session_id(), None).unwrap();
        events.into_iter().filter_map(|e| match e.payload {
            EventPayload::Error { message, .. } => Some(message),
            _ => None,
        }).collect()
    }

    /// A session with a history of 12 KB per turn, most of it tool results, that starts on
    /// `a/mock-smart` and has four more targets to fall back on.
    async fn long_session(&self, turns: u64) -> Arc<SessionConductor> {
        let session = self.long_session_on(turns, &[]).await;
        self.option(&session, "route", "a/mock-smart,a/mock-fast,b/mock-smart,b/mock-fast,c/mock-fast").await;
        session
    }

    /// The same with fixed targets and no route, as older versions saved it.
    async fn long_session_on(&self, turns: u64, targets: &[&str]) -> Arc<SessionConductor> {
        let cwd = self.tmp.path().display().to_string();
        let mut targets = targets.iter().map(|t| ModelTarget::parse_spec(t).unwrap());
        let meta = self.engine.store.create_session(NewSession {
            cwd, active_target: targets.next(), fallback_targets: targets.collect(), ..Default::default()
        }).unwrap();
        let text = |text: String| vec![Block::Text { text }];
        let events: Vec<Event> = (0..turns)
            .flat_map(|turn| {
                let call_id = format!("call{turn}");
                [
                    EventPayload::User {
                        message_id: format!("m{turn}"),
                        blocks: text(format!("request {turn}.")),
                        injected: false,
                    },
                    EventPayload::ToolCall {
                        call_id: call_id.clone(), name: "read".into(), kind: Default::default(),
                        input: json!({ "file": turn }), locations: Vec::new(),
                    },
                    EventPayload::ToolResult {
                        call_id, name: "read".into(), status: Default::default(),
                        output: text(format!("file {turn}. {}", "tool ".repeat(2_000))),
                        diff: None, is_error: false,
                    },
                    EventPayload::Text { blocks: text(format!("answer {turn}. {}", "word ".repeat(400))) },
                ]
                .map(|payload| (turn, payload))
            })
            .enumerate()
            .map(|(seq, (turn, payload))| Event::new(seq as u64 + 1, turn, &meta.session_id, payload))
            .collect();
        self.engine.store.append_events_batch(&events).unwrap();
        self.engine.load_session(&meta.session_id).await.unwrap()
    }
}

async fn say(session: &SessionConductor, text: &str) -> Result<SessionPromptResult, String> {
    session.prompt(vec![AcpContentBlock::Text { text: text.into() }]).await
}

fn failed_over(res: &SessionPromptResult) -> bool {
    res.meta.as_ref().is_some_and(|m| m.pointer("/omni/failover").is_some())
}

async fn effort(session: &SessionConductor) -> Option<String> {
    session.meta_snapshot().await.active_target.unwrap().effort
}

#[tokio::test]
async fn a_changed_category_applies_to_running_sessions() {
    let lab = Lab::new(&["a", "b"]).await;
    lab.category(&["a/mock-smart"]);
    let session = lab.session(&["code"], None).await;
    assert_eq!(lab.ask(&session, "first question").await.0, "a/mock-smart");

    lab.category(&["b/mock-fast", "a/mock-smart"]);
    let (target, reply) = lab.ask(&session, "second question").await;
    assert_eq!(target, "b/mock-fast");
    assert!(reply.contains("first question"), "the conversation must move along: {reply}");

    // The switch is visible to subscribers, and only happens once.
    lab.ask(&session, "third question").await;
    let events = lab.engine.read_session_events(&session.session_id(), None).unwrap();
    let switches = events
        .iter()
        .filter(|e| matches!(&e.payload, EventPayload::Meta { kind: MetaKind::AccountSwitched, .. }))
        .count();
    assert_eq!(switches, 1);

    // Same model, new effort.
    lab.category(&["mock/fast/latest/low"]);
    lab.ask(&session, "fourth question").await;
    assert_eq!(effort(&session).await.as_deref(), Some("low"));
}

#[tokio::test]
async fn a_better_provider_is_used_once_added_and_equal_ones_do_not_move_the_session() {
    let lab = Lab::new(&["m", "n"]).await;
    lab.tier("best", PlanTier::Plan20x);
    let one = lab.session(&["mock/smart"], None).await;
    let two = lab.session(&["mock/smart"], None).await;
    let first = lab.ask(&one, "hello").await.0;
    let second = lab.ask(&two, "hello").await.0;
    assert_ne!(first, second, "new sessions still take turns");

    // Neither other sessions taking turns nor another equal account moves a session.
    lab.add_account("equal").await;
    for _ in 0..3 {
        lab.session(&["mock/smart"], None).await;
        assert_eq!(lab.ask(&one, "again").await.0, first);
        assert_eq!(lab.ask(&two, "again").await.0, second);
    }
    lab.option(&one, "route", "mock/smart").await;
    assert_eq!(lab.ask(&one, "same route again").await.0, first);

    lab.add_account("best").await;
    assert_eq!(lab.ask(&one, "after").await.0, "best/mock-smart");
    assert_eq!(lab.ask(&two, "after").await.0, "best/mock-smart");

    // Removing it moves the session on, too.
    lab.engine.delete_account("best").unwrap();
    assert_ne!(lab.ask(&one, "removed").await.0, "best/mock-smart");
}

#[tokio::test]
async fn a_session_returns_to_its_first_choice_after_an_outage() {
    let lab = Lab::new(&["a", "b"]).await;
    let session = lab.session(&["a/mock-smart", "b/mock-fast"], None).await;
    lab.set("a", "mock_down", "");
    assert!(failed_over(&say(&session, "during the outage").await.unwrap()));
    assert_eq!(lab.last_reply(&session).0, "b/mock-fast");

    // A provider that just failed is left alone for a while instead of failing every turn.
    assert!(!failed_over(&say(&session, "still out").await.unwrap()));
    assert_eq!(lab.last_reply(&session).0, "b/mock-fast");

    // Signing in again (or setting the route again) says it is worth another try.
    lab.unset("a", "mock_down");
    lab.sign_in("a").await;
    let (target, reply) = lab.ask(&session, "back").await;
    assert_eq!(target, "a/mock-smart");
    assert!(reply.contains("still out"), "{reply}");
}

#[tokio::test]
async fn usage_limits_move_a_session_but_a_failed_usage_check_does_not() {
    let lab = Lab::new(&["a", "b"]).await;
    let session = lab.session(&["a/mock-smart", "b/mock-fast"], None).await;
    assert_eq!(lab.ask(&session, "one").await.0, "a/mock-smart");

    lab.set("a", "mock_limits_down", "");
    lab.engine.limits_cached(None, true).await.unwrap();
    assert_eq!(lab.ask(&session, "two").await.0, "a/mock-smart");
    lab.unset("a", "mock_limits_down");

    lab.set("a", "mock_quota_5h", "100");
    lab.engine.limits_cached(None, true).await.unwrap();
    assert_eq!(lab.ask(&session, "three").await.0, "b/mock-fast");

    lab.set("a", "mock_quota_5h", "5");
    lab.engine.limits_cached(None, true).await.unwrap();
    assert_eq!(lab.ask(&session, "four").await.0, "a/mock-smart");
}

#[tokio::test]
async fn a_failed_first_prompt_does_not_break_the_session() {
    let lab = Lab::new(&["a"]).await;
    lab.set("a", "mock_late_resume", "");
    lab.set("a", "mock_down", "");
    let session = lab.session(&["a/mock-smart"], None).await;
    assert!(say(&session, "lost question").await.unwrap_err().contains("503"));
    lab.unset("a", "mock_down");
    let (_, reply) = lab.ask(&session, "are you there").await;
    assert!(reply.contains("lost question"), "{reply}");
}

#[tokio::test]
async fn a_lost_conversation_is_rebuilt_in_the_same_turn() {
    for late in [false, true] {
        let lab = Lab::new(&["a"]).await;
        if late {
            lab.set("a", "mock_late_resume", "");
        }
        let session = lab.session(&["a/mock-smart"], None).await;
        lab.ask(&session, "remember the teapot").await;
        session.evict_warm_harness("a").await;
        fs::remove_dir_all(lab.account_file("a", "sessions")).unwrap();
        let (_, reply) = lab.ask(&session, "what was it").await;
        assert!(reply.contains("teapot"), "late={late}: {reply}");
        // The rebuilt conversation is the one that continues.
        session.evict_warm_harness("a").await;
        let (_, reply) = lab.ask(&session, "and again").await;
        assert!(reply.contains("teapot") && reply.contains("what was it"), "late={late}: {reply}");
    }
}

#[tokio::test]
async fn choices_made_in_a_session_survive_following_the_route() {
    let lab = Lab::new(&["a", "b"]).await;
    lab.category(&["mock/smart/latest/high"]);
    let session = lab.session(&["code"], None).await;
    lab.option(&session, "effort", "low").await;
    lab.option(&session, "fast_mode", "true").await;
    lab.ask(&session, "one").await;
    let target = session.meta_snapshot().await.active_target.unwrap();
    assert_eq!((target.effort.as_deref(), target.fast_mode), (Some("low"), true));
    // Setting the route starts over from what the route says.
    lab.option(&session, "route", "code").await;
    assert_eq!(effort(&session).await.as_deref(), Some("high"));

    // A model picked by hand stays picked.
    lab.option(&session, "model", "b/mock-fast").await;
    lab.category(&["a/mock-smart"]);
    assert_eq!(lab.ask(&session, "two").await.0, "b/mock-fast");

    // So does the model a fork was given.
    let source = lab.session(&["code"], None).await;
    lab.ask(&source, "fork me").await;
    let fork = lab
        .rpc("_omni/sessions/fork", json!({ "sessionId": source.session_id(), "model": "b/mock-fast" }))
        .await;
    let fork = lab.engine.load_session(fork["sessionId"].as_str().unwrap()).await.unwrap();
    assert_eq!(lab.ask(&fork, "forked").await.0, "b/mock-fast");
}

#[tokio::test]
async fn sessions_saved_by_older_versions_keep_their_effort() {
    let lab = Lab::new(&["a"]).await;
    let session = lab.session(&["mock/smart"], Some("high")).await;
    lab.ask(&session, "one").await;
    let id = session.session_id();
    let path = lab.engine.paths.session_meta(&id);
    let mut meta: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
    meta.as_object_mut().unwrap().remove("routeOptions");
    fs::write(&path, meta.to_string()).unwrap();
    let engine = OmniEngine::open(OmniPaths::new(lab.tmp.path().join("omni-home"))).unwrap();
    let session = engine.load_session(&id).await.unwrap();
    say(&session, "two").await.unwrap();
    assert_eq!(effort(&session).await.as_deref(), Some("high"));
}

#[tokio::test]
async fn a_route_changed_during_a_turn_wins_over_the_old_backups() {
    let lab = Lab::new(&["a", "b", "c"]).await;
    let session = lab.session(&["a/mock-down-after-progress", "c/mock-smart"], None).await;
    let running = Arc::clone(&session);
    let turn = tokio::spawn(async move { say(&running, "slow").await });
    while !session.is_busy().await {
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    lab.option(&session, "route", "b/mock-fast").await;
    turn.await.unwrap().unwrap();
    assert_eq!(lab.last_reply(&session).0, "b/mock-fast");
    let meta = session.meta_snapshot().await;
    assert_eq!(meta.active_target.unwrap().to_spec(), "b/mock-fast");
    assert_eq!(meta.route_chain, ["b/mock-fast"]);
}

#[tokio::test]
async fn a_provider_that_cannot_take_a_system_prompt_is_told_it_when_a_session_moves_there() {
    let lab = Lab::new(&["a", "b"]).await;
    lab.set("b", "mock_no_system_prompt", "");
    lab.category(&["a/mock-smart"]);
    let session = lab.session(&["code"], None).await;
    lab.option(&session, "system_prompt", "Speak like a pirate").await;
    // What the provider was sent for the last message, without the history it repeats.
    let sent = |reply: String| {
        let start = reply.find("reply_to: ").unwrap();
        reply[start..reply.find(" | known: ").unwrap()].to_owned()
    };
    let reply = lab.ask(&session, "one").await.1;
    assert!(reply.contains("sp=Speak like a pirate"), "{reply}");
    assert!(!sent(reply).contains("system_instructions"));

    lab.category(&["b/mock-smart"]);
    let (target, reply) = lab.ask(&session, "two").await;
    assert_eq!(target, "b/mock-smart");
    assert!(sent(reply).contains("Speak like a pirate"));
    assert!(!sent(lab.ask(&session, "three").await.1).contains("system_instructions"), "told once");

    // A changed prompt, then none at all.
    lab.option(&session, "system_prompt", "Speak plainly").await;
    let now = sent(lab.ask(&session, "four").await.1);
    assert!(now.contains("Speak plainly") && !now.contains("pirate"), "{now}");
    lab.option(&session, "system_prompt", "").await;
    assert!(sent(lab.ask(&session, "five").await.1).contains("no longer apply"));
    assert!(!sent(lab.ask(&session, "six").await.1).contains("system_instructions"));

    // A new conversation there has not heard it yet.
    lab.option(&session, "system_prompt", "Speak softly").await;
    lab.ask(&session, "seven").await;
    let fork = lab.rpc("_omni/sessions/fork", json!({ "sessionId": session.session_id() })).await;
    let fork = lab.engine.load_session(fork["sessionId"].as_str().unwrap()).await.unwrap();
    assert!(sent(lab.ask(&fork, "eight").await.1).contains("Speak softly"));
}

#[tokio::test]
async fn an_open_session_takes_the_levels_only_its_model_has() {
    let lab = Lab::new(&["a"]).await;
    lab.set("a", "mock_own_effort", "");
    lab.engine.list_models_cached(None, true).await.unwrap();
    let session = lab.session(&["a/mock-smart"], None).await;
    lab.option(&session, "effort", "persistent").await;
    lab.ask(&session, "hello").await;
    assert_eq!(effort(&session).await.as_deref(), Some("persistent"));
    let options = lab.engine.session_config_options(&session.meta_snapshot().await).await;
    let levels = &options.iter().find(|o| o.id == "effort").unwrap().options;
    assert!(levels.iter().any(|l| l.value == "persistent" && l.name == "Persistent"));

    let refused = lab
        .call("session/set_config_option", json!({
            "sessionId": session.session_id(), "configId": "effort", "value": "bogus"
        }))
        .await;
    let message = refused["error"]["message"].as_str().unwrap();
    assert!(message.contains("bogus") && message.contains("max, persistent"), "{message}");
}

#[tokio::test]
async fn a_history_too_long_is_shortened_once_on_the_same_model() {
    for answer in [
        "Prompt is too long",
        "Codex ran out of room in the model's context window. Start a new thread or clear earlier \
         history before retrying.",
        "Autocompact is thrashing: the context refilled to the limit within 3 turns of the previous \
         compact, 3 times in a row.",
    ] {
        let lab = Lab::new(&["a", "b", "c"]).await;
        let session = lab.long_session(100).await;
        for id in ["a", "b", "c"] {
            lab.set(id, "mock_window", "1000000");
            lab.set(id, "mock_too_long", answer);
        }

        let res = say(&session, "go on").await.unwrap();
        let calls = lab.calls("a");
        assert_eq!(calls.len(), 2, "one full try and one short one: {calls:?}");
        assert!(calls[0] > 1_000_000 && calls[1] < 210_000, "{calls:?}");
        assert!(lab.calls("b").is_empty() && lab.calls("c").is_empty());
        assert!(!failed_over(&res));
        assert_eq!(res.meta.unwrap()["omni"]["historyShortened"], true);
        let (target, reply) = lab.last_reply(&session);
        assert_eq!(target, "a/mock-smart");
        for part in ["request 0.", "request 99.", "file 99.", "answer 99.", "go on", "are left out here"] {
            assert!(reply.contains(part), "{part} is missing");
        }
        assert!(!reply.contains("answer 1."));
        assert_eq!(lab.provider_logs("a").await, 1, "the failed try leaves no copy behind");

        // The next message goes on from there, and so does another account.
        say(&session, "and on").await.unwrap();
        assert_eq!(lab.calls("a").len(), 3);
        lab.set("a", "mock_down", "");
        assert!(failed_over(&say(&session, "elsewhere").await.unwrap()));
        let calls = lab.calls("b");
        assert!(calls.len() == 1 && calls[0] < 210_000, "{calls:?}");

        // Omni itself still has everything.
        let events = lab.engine.read_session_events(&session.session_id(), None).unwrap();
        assert!(serde_json::to_string(&events).unwrap().contains("answer 1."));
    }
}

#[tokio::test]
async fn a_history_too_long_even_when_shortened_stops_and_says_so() {
    let lab = Lab::new(&["a", "b", "c"]).await;
    let session = lab.long_session(100).await;
    for id in ["a", "b", "c"] {
        lab.set(id, "mock_window", "1000");
    }
    for round in 1..=3 {
        let error = say(&session, "go on").await.unwrap_err();
        assert!(error.starts_with("This conversation is too long for `mock-smart`"), "{error}");
        assert!(error.contains("Start a new conversation"), "{error}");
        assert_eq!(lab.errors(&session).last(), Some(&error));
        assert_eq!(lab.calls("a").len(), 2 * round, "nothing happens without a new message");
    }
    // Only the very first try sent everything.
    let calls = lab.calls("a");
    assert!(calls[0] > 1_000_000 && calls[1..].iter().all(|size| *size < 210_000), "{calls:?}");
    assert!(lab.calls("b").is_empty() && lab.calls("c").is_empty());
    assert_eq!(lab.provider_logs("a").await, 0, "failed tries leave no copies behind");

    // It also knows after a restart that this conversation has to be short.
    let id = session.session_id();
    drop(session);
    let store = omni_core::store::SessionStore::new(OmniPaths::new(lab.tmp.path().join("omni-home")));
    assert_eq!(store.load_meta(&id).unwrap().history_limit, Some(200_000));
}

#[tokio::test]
async fn pictures_that_are_too_much_stay_with_omni_and_the_model_is_told() {
    let lab = Lab::new(&["a"]).await;
    let picture = base64::engine::general_purpose::STANDARD.encode(vec![7u8; 60_000]);
    let show = async |session: &SessionConductor| {
        session.prompt(vec![
            AcpContentBlock::Text { text: "look at this".into() },
            AcpContentBlock::Image { mime_type: "image/png".into(), data: picture.clone() },
        ]).await
    };
    let omni_has_it = |session: &SessionConductor| {
        let updates = session.replay_as_acp_updates().unwrap();
        serde_json::to_string(&updates).unwrap().contains(&picture)
    };

    // The pictures of a conversation pile up. It starts again without them, and the model knows.
    let session = lab.session(&["a/mock-smart"], None).await;
    lab.set("a", "mock_window", "100000");
    show(&session).await.unwrap();
    let res = show(&session).await;
    assert_eq!(lab.calls("a").len(), 3, "{res:?}");
    res.unwrap();
    let reply = lab.last_reply(&session).1;
    assert!(reply.contains("Earlier pictures are no longer included"), "{reply}");
    assert!(omni_has_it(&session));

    // The very first message fails: the provider's copy goes, the picture stays with Omni.
    let session = lab.session(&["a/mock-smart"], None).await;
    lab.set("a", "mock_window", "1000");
    let logs = lab.provider_logs("a").await;
    let error = show(&session).await.unwrap_err();
    assert!(error.starts_with("This message is too long"), "{error}");
    assert_eq!(lab.provider_logs("a").await, logs);
    assert!(omni_has_it(&session));
}

#[tokio::test]
async fn a_picture_the_agent_cannot_take_is_not_dropped_in_silence() {
    let lab = Lab::new(&["a", "b"]).await;
    let picture = base64::engine::general_purpose::STANDARD.encode(vec![7u8; 60_000]);
    let show = async |session: &SessionConductor| {
        session.prompt(vec![
            AcpContentBlock::Text { text: "what is this?".into() },
            AcpContentBlock::Image { mime_type: "image/png".into(), data: picture.clone() },
        ]).await.unwrap()
    };
    let warnings = |session: &SessionConductor| -> Vec<String> {
        let events = lab.engine.read_session_events(&session.session_id(), None).unwrap();
        events.into_iter().filter_map(|e| match e.payload {
            EventPayload::Meta { kind: MetaKind::Warning, message, .. } => Some(message),
            _ => None,
        }).collect()
    };
    lab.set("a", "mock_no_pictures", "");

    // The person reads it, the app gets a number, and the model knows that it does not see it.
    let session = lab.session(&["a/mock-smart"], None).await;
    let res = show(&session).await;
    assert_eq!(res.meta.unwrap()["omni"]["picturesNotSent"], 1);
    let told = warnings(&session);
    assert_eq!(told.len(), 1, "{told:?}");
    assert!(told[0].contains("can't take pictures through Omni yet"), "{told:?}");
    let reply = lab.last_reply(&session).1;
    assert!(reply.contains("You don't see it"), "{reply}");
    // Omni still has the picture.
    let updates = serde_json::to_string(&session.replay_as_acp_updates().unwrap()).unwrap();
    assert!(updates.contains(&picture));
    // The next message has no picture, so there is nothing to say.
    assert!(say(&session, "and now?").await.unwrap().meta.is_none());
    assert_eq!(warnings(&session).len(), 1);

    // The first agent is down and the next one takes pictures: it gets the picture.
    let session = lab.session(&["a/mock-fail-429", "b/mock-smart"], None).await;
    lab.set("b", "mock_window", "1000000");
    let res = show(&session).await;
    assert!(failed_over(&res));
    assert!(res.meta.unwrap()["omni"].get("picturesNotSent").is_none());
    assert!(lab.calls("b")[0] > picture.len(), "{:?}", lab.calls("b"));
}

#[tokio::test]
async fn a_message_that_is_too_long_itself_is_not_sent_twice() {
    let lab = Lab::new(&["a", "b"]).await;
    let session = lab.session(&["a/mock-smart", "b/mock-smart"], None).await;
    lab.set("a", "mock_window", "1000");
    lab.set("b", "mock_window", "1000");
    let error = say(&session, &"word ".repeat(1_000)).await.unwrap_err();
    assert!(error.starts_with("This message is too long for `mock-smart`"), "{error}");
    assert_eq!(lab.calls("a").len(), 1);
    assert!(lab.calls("b").is_empty());
}

#[tokio::test]
async fn a_message_is_never_tried_more_than_eight_times() {
    let ids: Vec<String> = (0..10).map(|n| format!("acc{n}")).collect();
    let lab = Lab::new(&ids.iter().map(String::as_str).collect::<Vec<_>>()).await;
    let models: Vec<String> = ids.iter().map(|id| format!("{id}/mock-smart")).collect();
    let session = lab.session(&models.iter().map(String::as_str).collect::<Vec<_>>(), None).await;
    for id in &ids {
        lab.set(id, "mock_down", "");
    }
    let error = say(&session, "hello").await.unwrap_err();
    assert!(error.starts_with("Omni tried this message 8 times and stopped."), "{error}");
    assert!(error.contains("503"), "{error}");
    assert_eq!(lab.errors(&session).len(), 8);
    for id in &ids {
        assert_eq!(lab.provider_logs(id).await, 0);
    }
}

#[tokio::test]
async fn a_turn_that_outgrows_the_model_goes_on_once_with_what_it_did() {
    let lab = Lab::new(&["a", "b"]).await;
    let session = lab.session(&["a/mock-down-after-progress", "b/mock-smart"], None).await;
    lab.set("a", "mock_window", "1000000");
    lab.set("b", "mock_window", "1000000");
    lab.set("a", "mock_too_long", "Prompt is too long");
    let error = say(&session, "update the button").await.unwrap_err();
    assert!(error.contains("even after Omni shortened it"), "{error}");
    let calls = lab.calls("a");
    assert!(calls.len() == 2 && calls[1] > calls[0], "the second try knows the first: {calls:?}");
    assert!(lab.calls("b").is_empty());
    assert_eq!(lab.provider_logs("a").await, 0);
}

#[tokio::test]
async fn an_account_without_quota_hands_on_the_short_form() {
    // The next account comes from the route, or from fixed fallbacks without any route.
    for fixed in [false, true] {
        let lab = Lab::new(&["a", "b", "c"]).await;
        let targets = ["a/mock-smart", "b/mock-smart"];
        let session = lab.long_session_on(100, if fixed { &targets } else { &[] }).await;
        if !fixed {
            lab.option(&session, "route", &targets.join(",")).await;
        }
        assert_eq!(session.meta_snapshot().await.route_chain.is_empty(), fixed);
        lab.set("a", "mock_window", "1000000");
        lab.set("b", "mock_window", "1000000");
        let limit = "You've hit your weekly limit · resets 6am (UTC)";
        lab.set("a", "mock_too_long", &format!("Prompt is too long · automatic compaction failed: {limit}"));
        lab.set("a", "mock_no_quota", limit);

        let res = say(&session, "go on").await;
        assert!(res.as_ref().is_ok_and(failed_over), "fixed={fixed}: {res:?}");
        assert_eq!(lab.last_reply(&session).0, "b/mock-smart");
        assert_eq!(lab.calls("a").len(), 2);
        let calls = lab.calls("b");
        assert!(calls.len() == 1 && calls[0] < 210_000, "{calls:?}");
        assert_eq!(lab.provider_logs("a").await, 0);
    }
}

#[tokio::test]
async fn a_history_that_fits_no_model_is_short_from_the_first_try() {
    let lab = Lab::new(&["a", "b", "c"]).await;
    let session = lab.long_session(450).await;
    lab.set("a", "mock_window", "1000000");
    say(&session, "go on").await.unwrap();
    let calls = lab.calls("a");
    assert!(calls.len() == 1 && calls[0] < 210_000, "{calls:?}");
    assert!(lab.last_reply(&session).1.contains("are left out here"));

    // Too long even so: the second try is shorter still.
    let session = lab.long_session(450).await;
    lab.set("a", "mock_window", "1000");
    say(&session, "go on").await.unwrap_err();
    let calls = lab.calls("a");
    assert!(calls.len() == 3 && calls[2] < 110_000, "{calls:?}");
}

#[tokio::test]
async fn a_slow_usage_check_holds_up_neither_a_new_session_nor_a_turn() {
    let lab = Lab::new(&["a", "b"]).await;
    for id in ["a", "b"] {
        lab.set(id, "mock_cache_ttl", "1");
    }
    let session = lab.session(&["a/mock-smart", "b/mock-fast"], None).await;
    assert_eq!(lab.ask(&session, "one").await.0, "a/mock-smart");

    for id in ["a", "b"] {
        lab.set(id, "mock_limits_delay_ms", "3000");
    }
    lab.set("a", "mock_quota_5h", "100");
    tokio::time::sleep(Duration::from_millis(1100)).await;
    let began = std::time::Instant::now();
    lab.session(&["a/mock-smart", "b/mock-fast"], None).await;
    lab.option(&session, "route", "a/mock-smart,b/mock-fast").await;
    assert_eq!(lab.ask(&session, "two").await.0, "a/mock-smart");
    assert!(began.elapsed() < Duration::from_millis(2000), "waited {:?}", began.elapsed());

    // What the check behind it finds counts from the next turn on.
    tokio::time::sleep(Duration::from_millis(3200)).await;
    assert_eq!(lab.ask(&session, "three").await.0, "b/mock-fast");
}

#[tokio::test]
async fn an_account_last_seen_used_up_is_checked_again_before_a_session_starts() {
    let lab = Lab::new(&["a", "b"]).await;
    for id in ["a", "b"] {
        lab.set(id, "mock_cache_ttl", "1");
        lab.set(id, "mock_quota_5h", "100");
    }
    lab.engine.limits_cached(None, true).await.unwrap();
    lab.set("b", "mock_quota_5h", "5");
    tokio::time::sleep(Duration::from_millis(1100)).await;
    let session = lab.session(&["a/mock-smart", "b/mock-fast"], None).await;
    assert_eq!(lab.ask(&session, "hello").await.0, "b/mock-fast");
}

#[tokio::test]
async fn a_usage_check_from_before_a_sign_in_does_not_count_after_it() {
    let lab = Lab::new(&[]).await;
    lab.engine.create_account("a".into(), "mock".into(), None).unwrap();
    lab.set("a", "mock_limits_delay_ms", "600");
    let engine = Arc::clone(&lab.engine);
    let check = tokio::spawn(async move { engine.limits_or_refresh(None).await.unwrap() });
    tokio::time::sleep(Duration::from_millis(200)).await;
    lab.sign_in("a").await;
    assert!(check.await.unwrap()[0].authenticated);
    assert!(lab.engine.limits(None).await.unwrap()[0].authenticated);
}

#[tokio::test]
async fn one_sign_in_leaves_what_is_known_of_other_accounts() {
    let lab = Lab::new(&["a"]).await;
    lab.session(&["a/mock-smart"], None).await;
    lab.set("a", "mock_limits_delay_ms", "3000");
    lab.set("a", "mock_models_delay_ms", "3000");
    lab.add_account("b").await;
    let began = std::time::Instant::now();
    lab.session(&["a/mock-smart"], None).await;
    assert!(began.elapsed() < Duration::from_millis(2000), "waited {:?}", began.elapsed());
}

#[tokio::test]
async fn known_models_are_used_after_a_restart_even_when_old() {
    let lab = Lab::new(&["a"]).await;
    lab.session(&["a/mock-smart"], None).await;
    lab.set("a", "mock_models_delay_ms", "3000");
    let file = lab.engine.paths.models_cache_file();
    let mut saved: Value = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
    saved["a"]["expiresAt"] = json!("2026-01-01T00:00:00Z");
    fs::write(&file, saved.to_string()).unwrap();

    let again = OmniEngine::open(OmniPaths::new(lab.tmp.path().join("omni-home"))).unwrap();
    let began = std::time::Instant::now();
    let models = again.models_or_refresh(None).await.unwrap();
    assert_eq!(models.len(), 2);
    assert!(began.elapsed() < Duration::from_millis(1500), "waited {:?}", began.elapsed());
}
