//! How a harness signs in, from its `initialize` answer's `authMethods`: each read as ACP's
//! `AuthMethod` and kept by its id, name and kind for clients (`HarnessDetail.authMethods`), for
//! as long as the daemon runs. A method that does not read as ACP's is left out. A `terminal`
//! method (listed because the daemon says `auth.terminal` at `initialize`, `start.rs`) keeps what
//! a client runs for it: the harness's own argv as the daemon starts it, the method's `args`
//! after it, and the variables its definition sets with the method's `env` (S3); a device that
//! may not sign the harness in is told the method without it ([`for_device`]). A method with no
//! `type` is read as the agent kind, as ACP's first version wrote one. An agent method whose
//! `_meta["terminal-auth"]` names a program of the harness's own to run (as some v1 harnesses
//! list their login, which `acp1` reads as the agent kind) is a terminal method that runs it.

use std::collections::BTreeMap;

use localixd_contracts::access::{AskTarget, Capability, Decision, DeviceGrant};
use localixd_contracts::acp::{AuthMethod, AuthMethodTerminal};
use localixd_contracts::ext::harnesses::HarnessDetail;
use localixd_contracts::ext::sign_in::{
    AuthMethodKind, HarnessAuthMethod, TerminalSignIn, TerminalVariable,
};
use localixd_contracts::ids::HarnessId;
use serde_json::Value;

use super::{HarnessEntry, Pool};
use crate::access::{Need, decision_for};

/// The methods `answer` (an `initialize` result) advertises, in its order; a terminal one with
/// what `entry`'s harness runs for it.
pub(super) fn methods(answer: &Value, entry: Option<&HarnessEntry>) -> Vec<HarnessAuthMethod> {
    let Some(listed) = answer.get("authMethods").and_then(Value::as_array) else {
        return Vec::new();
    };
    (listed.iter())
        .filter_map(|listed| {
            meta_terminal(listed, entry).or_else(|| {
                let method = serde_json::from_value::<AuthMethod>(typed(listed)?).ok()?;
                self::method(method, entry)
            })
        })
        .collect()
}

/// An agent method (no `type`, or `agent`) whose `_meta["terminal-auth"]` names the program to
/// run (`command`, its `args`, the variables `env` sets over the definition's): a terminal
/// method that runs it. None for any other method.
fn meta_terminal(method: &Value, entry: Option<&HarnessEntry>) -> Option<HarnessAuthMethod> {
    let map = method.as_object()?;
    if map
        .get("type")
        .is_some_and(|kind| kind.as_str() != Some("agent"))
    {
        return None;
    }
    let program = map.get("_meta")?.get("terminal-auth")?;
    let command = program.get("command")?.as_str()?.to_owned();
    let args = (program
        .get("args")
        .and_then(Value::as_array)
        .into_iter()
        .flatten())
    .filter_map(Value::as_str)
    .map(str::to_owned)
    .collect();
    let mut env: BTreeMap<String, String> = (entry.into_iter())
        .flat_map(|entry| entry.checked.set_env.iter())
        .map(|(name, value)| (name.clone(), value.clone()))
        .collect();
    for (name, value) in program
        .get("env")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
    {
        if let Some(value) = value.as_str() {
            env.insert(name.clone(), value.to_owned());
        }
    }
    let id = map
        .get("id")
        .or_else(|| map.get("methodId"))?
        .as_str()?
        .to_owned();
    Some(HarnessAuthMethod {
        id,
        name: map.get("name")?.as_str()?.to_owned(),
        description: map
            .get("description")
            .and_then(Value::as_str)
            .map(str::to_owned),
        kind: AuthMethodKind::Terminal.into(),
        terminal: Some(TerminalSignIn {
            command,
            args,
            env: (env.into_iter())
                .map(|(name, value)| TerminalVariable { name, value })
                .collect(),
        }),
    })
}

/// `method` with the `type` ACP reads it by: one without a type is the agent kind, as ACP's
/// first version wrote every agent method (and as some harnesses still answer the second), its
/// `id` the `methodId`. None for what is not an object.
fn typed(method: &Value) -> Option<Value> {
    let mut map = method.as_object()?.clone();
    if !map.contains_key("type") {
        map.insert("type".to_owned(), Value::from("agent"));
        if !map.contains_key("methodId")
            && let Some(id) = map.remove("id")
        {
            map.insert("methodId".to_owned(), id);
        }
    }
    Some(Value::Object(map))
}

/// One method as clients read it; a kind ACP adds later (its enum is `#[non_exhaustive]`) is
/// left out.
fn method(method: AuthMethod, entry: Option<&HarnessEntry>) -> Option<HarnessAuthMethod> {
    Some(match method {
        AuthMethod::Agent(agent) => HarnessAuthMethod {
            id: agent.method_id.0.to_string(),
            name: agent.name,
            description: agent.description,
            kind: AuthMethodKind::Agent.into(),
            terminal: None,
        },
        AuthMethod::Terminal(terminal) => HarnessAuthMethod {
            terminal: entry.and_then(|entry| run(entry, &terminal)),
            id: terminal.method_id.0.to_string(),
            name: terminal.name,
            description: terminal.description,
            kind: AuthMethodKind::Terminal.into(),
        },
        AuthMethod::Other(other) => HarnessAuthMethod {
            id: other.method_id.0.to_string(),
            name: other.name,
            description: None,
            kind: AuthMethodKind::Other.into(),
            terminal: None,
        },
        _ => return None,
    })
}

/// What a client runs for `terminal`: the harness's argv and the method's args, the variables
/// its definition sets and the method's, a later one of a name winning (ACP: "These values
/// override same-named variables in the base launch configuration"). None for a harness that
/// cannot run here.
fn run(entry: &HarnessEntry, terminal: &AuthMethodTerminal) -> Option<TerminalSignIn> {
    let launch = entry.launch.as_ref()?;
    let (command, rest) = launch.argv.split_first()?;
    let mut env: BTreeMap<&str, &str> = (entry.checked.set_env.iter())
        .map(|(name, value)| (name.as_str(), value.as_str()))
        .collect();
    for variable in &terminal.env {
        env.insert(&variable.name, &variable.value);
    }
    Some(TerminalSignIn {
        command: command.clone(),
        args: rest.iter().chain(&terminal.args).cloned().collect(),
        env: (env.into_iter())
            .map(|(name, value)| TerminalVariable {
                name: name.to_owned(),
                value: value.to_owned(),
            })
            .collect(),
    })
}

/// `detail` as a device with `grant` is told it: a terminal method's command only to one that may
/// sign the harness in (`agents.login`, S1), since it names the person's folders and the
/// variables the definition sets; to none when there is no grant (a connection gone).
#[must_use]
pub fn for_device(mut detail: HarnessDetail, grant: Option<&DeviceGrant>) -> HarnessDetail {
    let need = Need {
        capability: Capability::AgentsLogin,
        target: AskTarget {
            folder: None,
            harness: Some(detail.summary.id.clone()),
        },
    };
    if grant.is_none_or(|grant| decision_for(grant, &need, false) == Decision::Deny) {
        for method in detail.auth_methods.iter_mut().flatten() {
            method.terminal = None;
        }
    }
    detail
}

impl Pool {
    /// How `harness` signs in, as its last `initialize` of this run said; none before it was
    /// started, or when it named none.
    #[must_use]
    pub fn auth_methods(&self, harness: &HarnessId) -> Option<&[HarnessAuthMethod]> {
        (self.auth.get(harness))
            .map(Vec::as_slice)
            .filter(|methods| !methods.is_empty())
    }

    /// Keeps `methods` as `harness`'s; whether they differ from what was known.
    pub(super) fn signs_in(
        &mut self,
        harness: &HarnessId,
        methods: Vec<HarnessAuthMethod>,
    ) -> bool {
        let before = self.auth.insert(harness.clone(), methods);
        before.unwrap_or_default() != *self.auth.get(harness).map_or(&Vec::new(), |now| now)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_method_without_a_type_is_the_agent_kind() {
        // Some harnesses answer v2 with each method as v1 wrote it, no `type`: ACP's own
        // reading of that is the agent kind, and a method left out is one the person can't use.
        let answer = json!({ "authMethods": [
            { "methodId": "oauth-personal", "name": "Log in with Google" },
            { "id": "api-key", "name": "API key", "description": "A key" },
            { "type": "agent", "methodId": "plain", "name": "Plain" },
        ]});
        let read = methods(&answer, None);
        let ids: Vec<&str> = read.iter().map(|method| method.id.as_str()).collect();
        assert_eq!(ids, ["oauth-personal", "api-key", "plain"]);
        assert!(
            read.iter()
                .all(|method| method.kind == AuthMethodKind::Agent)
        );
        assert_eq!(read[1].description.as_deref(), Some("A key"));
    }

    #[test]
    fn a_method_whose_meta_names_a_terminal_program_is_the_terminal_kind() {
        // Some harnesses list their own login program only under `_meta["terminal-auth"]`, with
        // no `type`: asked to sign in by itself such a harness answers that it needs signing in.
        // `acp1` hands it on as v2 wrote it: `type` agent, `methodId`, `_meta` kept.
        let answer = json!({ "authMethods": [{
            "type": "agent",
            "methodId": "copilot-login",
            "name": "Log in with Copilot CLI",
            "description": "Run `copilot login` in the terminal",
            "_meta": { "terminal-auth": {
                "command": "/opt/copilot/copilot",
                "args": ["login"],
                "env": { "COPILOT_HOME": "/root/.copilot" },
                "label": "Copilot Login",
            }},
        }]});
        let read = methods(&answer, None);
        assert_eq!(read.len(), 1);
        assert_eq!(read[0].id, "copilot-login");
        assert_eq!(read[0].kind, AuthMethodKind::Terminal);
        assert_eq!(
            read[0].terminal,
            Some(TerminalSignIn {
                command: "/opt/copilot/copilot".to_owned(),
                args: vec!["login".to_owned()],
                env: vec![TerminalVariable {
                    name: "COPILOT_HOME".to_owned(),
                    value: "/root/.copilot".to_owned(),
                }],
            })
        );
    }

    #[test]
    fn a_method_that_reads_as_nothing_is_still_left_out() {
        let answer =
            json!({ "authMethods": [{ "name": "No id" }, "text", { "type": "terminal" }] });
        assert_eq!(methods(&answer, None), Vec::<HarnessAuthMethod>::new());
    }
}
