//! How a harness signs in, from its `initialize` answer's `authMethods`: each read as ACP's
//! `AuthMethod` and kept by its id, name and kind for clients (`HarnessDetail.authMethods`), for
//! as long as the daemon runs. A method that does not read as ACP's is left out. A `terminal`
//! method (listed because the daemon says `auth.terminal` at `initialize`, `start.rs`) also keeps
//! what the daemon runs for it ([`SignInRun`]): the harness's own argv as the daemon starts it,
//! the method's `args` after it, and the variables its definition sets with the method's `env`
//! (S3). No client is told that: one runs the method by opening `_ai.localix/terminals/open` with
//! source `signIn`, which the daemon runs in a terminal of its own (`terminals/source.rs`). A
//! method with no `type` is read as the agent kind, as ACP's first version wrote one. An agent
//! method whose `_meta["terminal-auth"]` names a program of the harness's own to run (as some v1
//! harnesses list their login, which `acp1` reads as the agent kind) is a terminal method that
//! runs it. What the harness's definition declares of a terminal method's flows, and the methods
//! it declares that the harness does not list, are given after (`flows.rs`).

use std::collections::BTreeMap;

use localixd_contracts::acp::{AuthMethod, AuthMethodTerminal};
use localixd_contracts::ext::sign_in::{AuthFlow, AuthMethodKind, HarnessAuthMethod};
use localixd_contracts::ids::HarnessId;
use serde_json::Value;

use super::{HarnessEntry, Pool};
use crate::access::boundary::SIGN_IN_PROGRAM;

pub use flows::{Declared, FlowChange, SignInRule, SignInVariant};

mod flows;

/// What the daemon runs for a terminal sign-in method, in a terminal of its own: the program and
/// its arguments, and the variables set over the harness's environment.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SignInRun {
    /// The program first, then its arguments.
    pub argv: Vec<String>,
    /// The variables the definition and the method set, the method's winning.
    pub env: BTreeMap<String, String>,
}

/// A sign-in method as the daemon keeps it: what clients are told, and for a terminal method the
/// program it runs (none for another kind, or a harness that cannot run here).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SignInMethod {
    /// The method as `HarnessDetail.authMethods` lists it.
    pub told: HarnessAuthMethod,
    /// What runs for it.
    pub run: Option<SignInRun>,
    /// How it signs in run as given, when its definition says.
    pub flow: Option<AuthFlow>,
    /// The other ways it signs in, as its definition declares them.
    pub variants: Vec<SignInVariant>,
}

impl SignInMethod {
    /// A method with no way to sign in named yet: only its definition's rules name any
    /// (`flows::ruled`).
    fn new(
        id: String,
        name: String,
        description: Option<String>,
        kind: AuthMethodKind,
        run: Option<SignInRun>,
    ) -> Self {
        Self {
            told: HarnessAuthMethod {
                id,
                name,
                description,
                kind: kind.into(),
                flow: None,
                flows: None,
            },
            run,
            flow: None,
            variants: Vec::new(),
        }
    }
}

/// The methods `answer` (an `initialize` result) advertises, in its order, then those `entry`'s
/// definition declares; a terminal one with what `entry`'s harness runs for it and its flows.
pub(super) fn methods(answer: &Value, entry: Option<&HarnessEntry>) -> Vec<SignInMethod> {
    let listed = answer.get("authMethods").and_then(Value::as_array);
    let mut methods: Vec<SignInMethod> = (listed.into_iter().flatten())
        .filter_map(|listed| {
            meta_terminal(listed, entry).or_else(|| {
                let method = serde_json::from_value::<AuthMethod>(typed(listed)?).ok()?;
                self::method(method, entry)
            })
        })
        .collect();
    flows::ruled(&mut methods, entry);
    methods
}

/// An agent method (no `type`, or `agent`) whose `_meta["terminal-auth"]` names the program to
/// run (`command`, its `args`, the variables `env` sets over the definition's): a terminal
/// method that runs it. None for any other method.
fn meta_terminal(method: &Value, entry: Option<&HarnessEntry>) -> Option<SignInMethod> {
    let map = method.as_object()?;
    if map
        .get("type")
        .is_some_and(|kind| kind.as_str() != Some("agent"))
    {
        return None;
    }
    let program = map.get("_meta")?.get(SIGN_IN_PROGRAM)?;
    let command = program.get("command")?.as_str()?.to_owned();
    let args: Vec<String> = (program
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
    let run = SignInRun {
        argv: std::iter::once(command).chain(args).collect(),
        env,
    };
    Some(SignInMethod::new(
        id,
        map.get("name")?.as_str()?.to_owned(),
        map.get("description")
            .and_then(Value::as_str)
            .map(str::to_owned),
        AuthMethodKind::Terminal,
        Some(run),
    ))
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
fn method(method: AuthMethod, entry: Option<&HarnessEntry>) -> Option<SignInMethod> {
    Some(match method {
        AuthMethod::Agent(agent) => SignInMethod::new(
            agent.method_id.0.to_string(),
            agent.name,
            agent.description,
            AuthMethodKind::Agent,
            None,
        ),
        AuthMethod::Terminal(terminal) => {
            let run = entry.and_then(|entry| run(entry, &terminal));
            SignInMethod::new(
                terminal.method_id.0.to_string(),
                terminal.name,
                terminal.description,
                AuthMethodKind::Terminal,
                run,
            )
        }
        AuthMethod::Other(other) => SignInMethod::new(
            other.method_id.0.to_string(),
            other.name,
            None,
            AuthMethodKind::Other,
            None,
        ),
        _ => return None,
    })
}

/// What the daemon runs for `terminal`: the harness's argv and the method's args, the variables
/// its definition sets and the method's, a later one of a name winning (ACP: "These values
/// override same-named variables in the base launch configuration"). None for a harness that
/// cannot run here.
fn run(entry: &HarnessEntry, terminal: &AuthMethodTerminal) -> Option<SignInRun> {
    let launch = entry.launch.as_ref()?;
    if launch.argv.is_empty() {
        return None;
    }
    let mut env = entry.checked.set_env.clone();
    for variable in &terminal.env {
        env.insert(variable.name.clone(), variable.value.clone());
    }
    let argv = launch.argv.iter().chain(&terminal.args).cloned().collect();
    Some(SignInRun { argv, env })
}

impl Pool {
    /// How `harness` signs in, as its last `initialize` of this run said and clients are told
    /// it; none before it was started, or when it named none.
    #[must_use]
    pub fn auth_methods(&self, harness: &HarnessId) -> Option<Vec<HarnessAuthMethod>> {
        (self.sign_in_methods(harness))
            .map(|methods| methods.iter().map(|method| method.told.clone()).collect())
    }

    /// The methods `harness` signs in by, with what a terminal one runs; none before it was
    /// started, or when it named none.
    #[must_use]
    pub fn sign_in_methods(&self, harness: &HarnessId) -> Option<&[SignInMethod]> {
        (self.auth.get(harness))
            .map(Vec::as_slice)
            .filter(|methods| !methods.is_empty())
    }

    /// Keeps `methods` as `harness`'s; whether they differ from what was known.
    /// Clients are told of a change only when what they read of the methods changed.
    pub(super) fn signs_in(&mut self, harness: &HarnessId, methods: Vec<SignInMethod>) -> bool {
        let before = self.auth_methods(harness);
        self.auth.insert(harness.clone(), methods);
        before != self.auth_methods(harness)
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
        let ids: Vec<&str> = read.iter().map(|method| method.told.id.as_str()).collect();
        assert_eq!(ids, ["oauth-personal", "api-key", "plain"]);
        assert!(
            read.iter()
                .all(|method| method.told.kind == AuthMethodKind::Agent && method.run.is_none())
        );
        assert_eq!(read[1].told.description.as_deref(), Some("A key"));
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
        assert_eq!(read[0].told.id, "copilot-login");
        assert_eq!(read[0].told.kind, AuthMethodKind::Terminal);
        assert_eq!(
            read[0].run,
            Some(SignInRun {
                argv: vec!["/opt/copilot/copilot".to_owned(), "login".to_owned()],
                env: BTreeMap::from([("COPILOT_HOME".to_owned(), "/root/.copilot".to_owned())]),
            })
        );
    }

    #[test]
    fn a_method_that_reads_as_nothing_is_still_left_out() {
        let answer =
            json!({ "authMethods": [{ "name": "No id" }, "text", { "type": "terminal" }] });
        assert_eq!(methods(&answer, None), Vec::<SignInMethod>::new());
    }
}
