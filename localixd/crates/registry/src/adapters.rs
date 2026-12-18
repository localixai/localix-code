//! The registry's agents that are an ACP adapter for a command-line agent installed on its own:
//! the adapter is its own download, so detection never finds it, while the agent it speaks for
//! is on PATH. Which entry adapts which command the registry does not say, so it is data, the
//! one list of `data/adapters.json` (AGENTS.md D1), read here and nowhere else; no branch names
//! an agent. The shell adds an adapter whose command it finds and that is not here yet, as its
//! own instructions install it: its npm package, globally, at the version the registry lists
//! ([`spec`]). Detection then finds it on PATH as the registry's entry, so a person who has the
//! agent starts with its harness ready.
//!
//! An adapter's entry also carries what the daemon reads of that harness by path, which the
//! registry does not say either: its `limits` (where it says its plan's usage, S8) and its
//! `subagents`. [`ruled`] gives them to the installed or found definition of that id when the
//! definition has none of its own; a person's `harnesses.toml` still changes or replaces them.
//!
//! And its `terminal`: the agent's own command, which a client opens in a terminal in place of
//! the chat (`_ai.localix/terminals/open`), with the adapter's environment.
//!
//! It also gives an adapter's `bind`: the variable that points the adapter at the agent the person
//! installed and signed in to, which the adapter runs in place of its own copy. That copy is a
//! build per platform npm installs beside it; an adapter whose entry says how to run it (`own`,
//! the arguments after the adapter's command) runs it, unbound, where the person's program is not
//! found, so an added adapter can run. On a system no build names (Android: Node names it
//! `android`) npm installs none, so there the adapter is given no `own`, and the agent's command
//! is required, with its own install page (`url`) for a client to link to.

use std::collections::BTreeMap;

use localixd_harness::definition::{
    Arg, Argv, EnvName, Filled, HarnessDefinition, HttpsUrl, Requirement, SessionsAt,
};
use localixd_harness::rules::{LimitRules, SubagentRules};
use serde::Deserialize;

use crate::entry::Entry;

/// The list as built in.
const BUILT_IN: &str = include_str!("../data/adapters.json");

/// A registry entry that is an adapter, and the command that says its agent is installed.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Adapter {
    /// The registry's id of the adapter.
    pub harness: String,
    /// The agent's own command, a bare name looked for on PATH.
    pub command: String,
    /// The adapter's npm package, unversioned (`@scope/name` or `name`).
    pub package: String,
    /// Where it says its plan's usage, when it does.
    #[serde(default)]
    pub limits: Option<LimitRules>,
    /// How it marks its subagents' work, when it runs them in its session.
    #[serde(default)]
    pub subagents: Option<SubagentRules>,
    /// How its own session files mark a turn's beginning and end, when they do.
    #[serde(default)]
    pub turns: Option<localixd_harness::turns::TurnMarks>,
    /// Where its own session files sit on disk, when known.
    #[serde(default, rename = "sessionsAt")]
    pub sessions_at: Option<SessionsAt>,
    /// The variables that get the path of a command on PATH: the agent the person installed,
    /// which the adapter runs in place of its own copy.
    #[serde(default)]
    pub bind: Option<BTreeMap<EnvName, Filled>>,
    /// The arguments after the adapter's command that run the copy of its agent it carries.
    #[serde(default)]
    pub own: Option<Vec<Arg>>,
    /// The agent's own install page, the vendor's.
    #[serde(default)]
    pub url: Option<HttpsUrl>,
}

/// `definitions`, each given the `limits`, `subagents` and `bind` of the adapter of its id in
/// `adapters` where it has none of its own, and the agent's command as its `terminal`. Where
/// `carried` (this system has builds of the adapters' own), its `own` too; where not, an adapter
/// that binds its agent requires the agent's command, with its install page.
#[must_use]
pub fn ruled(
    adapters: &[Adapter],
    definitions: &[HarnessDefinition],
    carried: bool,
) -> Vec<HarnessDefinition> {
    definitions
        .iter()
        .map(|definition| {
            let mut definition = definition.clone();
            let id = definition.id.as_str();
            if let Some(adapter) = adapters.iter().find(|adapter| adapter.harness == id) {
                if definition.limits.is_none() {
                    definition.limits.clone_from(&adapter.limits);
                }
                if definition.subagents.is_none() {
                    definition.subagents.clone_from(&adapter.subagents);
                }
                if definition.turns.is_none() {
                    definition.turns.clone_from(&adapter.turns);
                }
                if definition.sessions_at.is_none() {
                    definition.sessions_at.clone_from(&adapter.sessions_at);
                }
                if definition.bind.is_none() {
                    definition.bind.clone_from(&adapter.bind);
                }
                if definition.terminal.is_none() {
                    definition.terminal = terminal(&adapter.command);
                }
                carries(&mut definition, adapter, carried);
            }
            definition
        })
        .collect()
}

/// `definition` given what of its agent `adapter` carries: its `own` where this system has its
/// builds; else, when the adapter binds its agent, the agent's command required beside what the
/// definition requires already (an npm build's `node`, the path it was found at), with its page.
/// A definition's own `own`, and a requirement of the agent's command it has, are kept.
fn carries(definition: &mut HarnessDefinition, adapter: &Adapter, carried: bool) {
    if definition.own.is_some() {
        return;
    }
    if carried && adapter.own.is_some() {
        definition.own.clone_from(&adapter.own);
        return;
    }
    let Ok(command) = Filled::try_from(adapter.command.as_str()) else {
        return;
    };
    if definition.bind.is_none() {
        return;
    }
    let requires = definition.requires.get_or_insert_with(Vec::new);
    if requires.iter().all(|need| need.command != command) {
        requires.push(Requirement {
            command,
            version_args: None,
            tested: None,
            install: None,
            upgrade: None,
            url: adapter.url.clone(),
        });
    }
}

/// The agent's command alone as an argv; none for a name an argv refuses (`parse` keeps the
/// list's commands bare names, which it takes).
fn terminal(command: &str) -> Option<Argv> {
    let arg = Arg::try_from(command).ok()?;
    Argv::try_from(vec![arg]).ok()
}

/// The built-in list; a damaged one is no list (its test keeps it whole).
#[must_use]
pub fn built_in() -> Vec<Adapter> {
    parse(BUILT_IN).unwrap_or_default()
}

/// A list read from JSON; none when it is not one, or a command is not a bare name.
#[must_use]
pub fn parse(text: &str) -> Option<Vec<Adapter>> {
    let list: Vec<Adapter> = serde_json::from_str(text).ok()?;
    let bare = |command: &str| !command.is_empty() && !command.contains('/');
    let package = |name: &str| !name.is_empty() && !name.contains(['@', ' ']) || scoped(name);
    list.iter()
        .all(|adapter| {
            !adapter.harness.is_empty() && bare(&adapter.command) && package(&adapter.package)
        })
        .then_some(list)
}

/// Whether `name` is `@scope/name`, with no version.
fn scoped(name: &str) -> bool {
    name.strip_prefix('@')
        .and_then(|rest| rest.split_once('/'))
        .is_some_and(|(scope, base)| {
            !scope.is_empty() && !base.is_empty() && !base.contains(['@', '/', ' '])
        })
}

/// What npm installs for `adapter`: its package at the version `entry`, its registry entry,
/// lists, so the adapter is the one the registry vouches for.
#[must_use]
pub fn spec(adapter: &Adapter, entry: &Entry) -> String {
    format!("{}@{}", adapter.package, entry.version.as_str())
}

/// What is here of a harness an adapter could be.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Here {
    /// The version of the adapter's npm package its command runs from, when it runs from one:
    /// an adapter installed so is kept at the registry's version.
    pub package: Option<String>,
}

/// What to do for an adapter.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Job<'a> {
    /// Install it: its agent is on PATH, and no harness of its id is here.
    Install(&'a Adapter, &'a Entry),
    /// Install the registry's version over the one its npm package is at.
    Upgrade(&'a Adapter, &'a Entry),
}

impl<'a> Job<'a> {
    /// The adapter.
    #[must_use]
    pub const fn adapter(&self) -> &'a Adapter {
        match self {
            Self::Install(adapter, _) | Self::Upgrade(adapter, _) => adapter,
        }
    }

    /// Its registry entry.
    #[must_use]
    pub const fn entry(&self) -> &'a Entry {
        match self {
            Self::Install(_, entry) | Self::Upgrade(_, entry) => entry,
        }
    }
}

/// What to do now, in the list's order: for each adapter the registry lists whose agent
/// `on_path` finds, an install when no harness of its id is `here`, an upgrade when its npm
/// package is at another version than the registry's, else nothing.
#[must_use]
pub fn plan<'a>(
    adapters: &'a [Adapter],
    entries: &'a [Entry],
    here: &BTreeMap<String, Here>,
    on_path: impl Fn(&str) -> bool,
) -> Vec<Job<'a>> {
    adapters
        .iter()
        .filter_map(|adapter| {
            let entry = entries.iter().find(|entry| entry.id == adapter.harness)?;
            let job = match here.get(&adapter.harness) {
                None => Job::Install(adapter, entry),
                Some(Here { package: Some(at) }) if at != entry.version.as_str() => {
                    Job::Upgrade(adapter, entry)
                }
                Some(_) => return None,
            };
            on_path(&adapter.command).then_some(job)
        })
        .collect()
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests;
