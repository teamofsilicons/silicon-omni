//! A running session follows its route: changed categories, new or recovered providers and lost
//! provider conversations all take effect on the next prompt, without starting a new session.

use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use omni_core::acp_server::AcpConnection;
use omni_core::conductor::SessionConductor;
use omni_core::{OmniEngine, OmniPaths};
use omni_protocol::{AcpContentBlock, AuthStep, EventPayload, MetaKind, PlanTier, SessionPromptResult};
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
