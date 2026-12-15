//! Tests of what makes a server's agents ready before it is said to run: each agent's harness and
//! ACP adapter, the adapter pinned at the registry's version, localixd's list read for each chosen
//! agent, and when the check is taken.

use std::time::{Duration, SystemTime};

use super::*;
use crate::local::plan::{Agent, Step, System, adding, whole};

const REGISTRY: &str = r#"{"url":"x","fetchedAt":1,"entries":[
  {"id":"claude-acp","name":"Claude Agent","version":"0.115.0"},
  {"id":"codex-acp","name":"Codex","version":"2.13.0"}
],"icons":{}}"#;

#[test]
fn each_agent_is_one_harness_and_only_the_npm_agents_bring_an_adapter() {
    assert_eq!(harness(Agent::Claude), "claude-acp");
    assert_eq!(harness(Agent::Codex), "codex-acp");
    assert_eq!(harness(Agent::Llx), "localix-cli");
    assert_eq!(
        adapter(Agent::Claude),
        Some("@agentclientprotocol/claude-agent-acp")
    );
    assert_eq!(
        adapter(Agent::Codex),
        Some("@agentclientprotocol/codex-acp")
    );
    assert_eq!(adapter(Agent::Llx), None);
}

#[test]
fn the_adapter_is_pinned_at_the_registrys_version_as_localixd_keeps_it() {
    assert_eq!(
        registry_version(REGISTRY, "codex-acp").as_deref(),
        Some("2.13.0")
    );
    assert_eq!(registry_version(REGISTRY, "gemini"), None);
    assert_eq!(registry_version("not json", "codex-acp"), None);
    assert_eq!(
        install_line(Agent::Claude, Some("0.115.0")),
        "npm install --global --no-audit --no-fund @anthropic-ai/claude-code \
         @agentclientprotocol/claude-agent-acp@0.115.0"
    );
    assert_eq!(
        install_line(Agent::Codex, None),
        "npm install --global --no-audit --no-fund @openai/codex @agentclientprotocol/codex-acp"
    );
    assert_eq!(
        install_line(Agent::Llx, Some("1.0.0")),
        Agent::Llx.install()
    );
}

#[test]
fn the_kept_registry_is_read_again_past_an_hour_as_localixd_does() {
    let now = SystemTime::UNIX_EPOCH + Duration::from_secs(10_000);
    assert!(registry_fresh(Some(now - Duration::from_secs(60)), now));
    assert!(!registry_fresh(Some(now - Duration::from_secs(3601)), now));
    assert!(!registry_fresh(None, now));
}

const LISTED: &str = r#"[
  {"id":"claude-acp","name":"Claude Agent","state":{"kind":"ready"},"source":"detected"},
  {"id":"codex-acp","name":"Codex","state":{"kind":"missing","command":"codex-acp"},"source":"detected"},
  {"id":"localix-cli","name":"Localix CLI","state":{"kind":"outdated","command":"llx","found":"0.1.0","tested":"0.2.0"}}
]"#;

#[test]
fn an_agent_is_ready_when_localixd_lists_its_harness_as_one_that_runs() {
    assert_eq!(unready(LISTED, &[Agent::Claude, Agent::Llx]), Ok(()));
    assert_eq!(
        unready(LISTED, &[Agent::Claude, Agent::Codex]),
        Err("localixd cannot run Codex yet: it needs codex-acp".to_owned())
    );
    assert_eq!(
        unready("[]", &[Agent::Claude, Agent::Llx]),
        Err("localixd cannot run Claude Code yet: it does not list it; \
             localixd cannot run Localix CLI yet: it does not list it"
            .to_owned())
    );
    assert!(unready("localixd: no", &[Agent::Claude]).is_err());
    assert_eq!(unready("[]", &[]), Ok(()));
}

#[test]
fn every_plan_that_starts_checks_the_agents_just_before() {
    assert_eq!(
        whole(&[Agent::Codex], System::Kept),
        vec![
            Step::Setup,
            Step::Agent(Agent::Codex),
            Step::Check,
            Step::Start
        ]
    );
    assert_eq!(
        adding(&[Agent::Llx]),
        vec![Step::Agent(Agent::Llx), Step::Check, Step::Start]
    );
    let update = vec![Step::UpdateAgent(Agent::Claude), Step::Start];
    assert_eq!(
        checked(update),
        vec![Step::UpdateAgent(Agent::Claude), Step::Check, Step::Start]
    );
    let planned = whole(&Agent::ALL, System::Prepared);
    assert_eq!(checked(planned.clone()), planned);
    assert_eq!(checked(vec![Step::UpdateSystem]), vec![Step::UpdateSystem]);
}

#[test]
fn the_check_is_taken_again_whenever_a_step_before_it_was() {
    assert!(passed_over(Step::Check, true, false));
    assert!(!passed_over(Step::Check, true, true));
    assert!(!passed_over(Step::Check, false, false));
    assert!(passed_over(Step::Setup, true, true));
    assert!(!passed_over(Step::Start, true, false));
    assert!(!passed_over(Step::UpdateNode, true, false));
}

#[test]
fn the_check_reads_as_its_kind_and_is_the_servers_own() {
    let json = serde_json::to_string(&Step::Check).unwrap_or_default();
    assert_eq!(json, r#"{"step":"check"}"#);
    assert!(!Step::Check.shared() && !Step::Check.updates());
    assert_eq!(Step::Check.label(), "Agents ready");
}
