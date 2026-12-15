//! What a server holds: the versions of its Ubuntu, Node.js, localixd, the revision of its
//! system's packages and each agent's version, kept in its folder as `versions.json`, written by
//! every install and update, and read by the page and by the updater to know what is newer.
//!
//! A server made before the file existed is read from its steps' marks (which name the files
//! taken) or, when it was copied from the prepared system, as the app's own pins; an agent's
//! version is read from the files its installer left (npm's `package.json`, localixd's install
//! folder), never by running it.

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::pins::{BUILTIN, Pins};
use super::plan::Agent;
use crate::update::version::Version;

/// The file in a server's folder.
pub const FILE: &str = "versions.json";

/// A localixd that was tried and taken back, and why: the updater does not try it again on its
/// own.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Refused {
    /// The version that did not start.
    pub version: String,
    /// Why, in the words of what failed.
    pub why: String,
}

/// What one server holds; a field it does not know is absent.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Held {
    /// Ubuntu's version.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ubuntu: Option<String>,
    /// Node.js's version.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub node: Option<String>,
    /// localixd's version.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub localixd: Option<String>,
    /// The revision of the system's packages.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub system: Option<String>,
    /// Each installed agent's version.
    #[serde(default)]
    pub agents: BTreeMap<Agent, String>,
    /// The last localixd taken back, when one was.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refused: Option<Refused>,
}

impl Held {
    /// Takes the versions of `pins`, as a copy of the prepared system made of them holds.
    pub fn take_pins(&mut self, pins: &Pins) {
        self.ubuntu = Some(pins.ubuntu.version.to_string());
        self.node = Some(pins.node.version.to_string());
        self.localixd = Some(pins.localixd.version.to_string());
        self.system = Some(pins.system.to_string());
    }
}

/// What a server in folder `dir` holds: its file, with what it lacks read from its marks.
pub fn read(dir: &Path) -> Held {
    let mut held: Held = fs::read_to_string(dir.join(FILE))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default();
    let mark = |name: &str| fs::read_to_string(dir.join("done").join(name)).ok();
    let between = |text: Option<String>, before: &str, after: &str| {
        let text = text?;
        let rest = text.strip_prefix(before)?;
        Some(rest.split(after).next()?.to_owned())
    };
    held.ubuntu = held
        .ubuntu
        .or_else(|| between(mark("ubuntu"), "ubuntu-base-", "-base"));
    held.node = held
        .node
        .or_else(|| between(mark("node"), "node-v", "-linux"));
    held.localixd = held
        .localixd
        .or_else(|| between(mark("localixd"), "localixd-", "-linux"));
    held.system = held
        .system
        .or_else(|| mark("tools").and_then(|pin| pin.strip_prefix("tools-").map(str::to_owned)));
    if mark("copy").is_some() {
        // Copied before the file was written: only the app's own pins were ever copied.
        let mut own = Held::default();
        own.take_pins(&BUILTIN);
        held.ubuntu = held.ubuntu.or(own.ubuntu);
        held.node = held.node.or(own.node);
        held.localixd = held.localixd.or(own.localixd);
        held.system = held.system.or(own.system);
    }
    held
}

/// Writes what a server holds, whole.
pub fn write(dir: &Path, held: &Held) -> io::Result<()> {
    let text = serde_json::to_string_pretty(held).map_err(io::Error::other)?;
    fs::create_dir_all(dir)?;
    let aside = dir.join(format!("{FILE}.part"));
    fs::write(&aside, text)?;
    fs::rename(aside, dir.join(FILE))
}

/// Changes what a server holds and writes it.
pub fn change(dir: &Path, change: impl FnOnce(&mut Held)) -> io::Result<Held> {
    let mut held = read(dir);
    change(&mut held);
    write(dir, &held)?;
    Ok(held)
}

/// A server was copied from the prepared system of `pins`.
pub fn copied(dir: &Path, pins: &Pins) -> io::Result<()> {
    change(dir, |held| held.take_pins(pins)).map(drop)
}

/// Reads every agent's version again from the server's system at `root`, into what it holds.
pub fn agents(dir: &Path, root: &Path) -> io::Result<Held> {
    change(dir, |held| {
        held.agents = Agent::ALL
            .into_iter()
            .filter_map(|agent| agent_version(root, agent).map(|version| (agent, version)))
            .collect();
    })
}

/// The version of `agent` in the system at `root`, from the files its installer left.
pub fn agent_version(root: &Path, agent: Agent) -> Option<String> {
    let package = |name: &str| {
        let file = root
            .join("usr/local/lib/node_modules")
            .join(name)
            .join("package.json");
        let text = fs::read_to_string(file).ok()?;
        let read: serde_json::Value = serde_json::from_str(&text).ok()?;
        read.get("version")?.as_str().map(str::to_owned)
    };
    match agent {
        Agent::Claude => package("@anthropic-ai/claude-code"),
        Agent::Codex => package("@openai/codex"),
        Agent::Llx => {
            let folder = root.join("root/.localixd/agents/localix-cli");
            fs::read_dir(folder)
                .ok()?
                .filter_map(Result::ok)
                .filter_map(|entry| entry.file_name().into_string().ok())
                .filter_map(|name| Version::parse(&name).map(|version| (version, name)))
                .max()
                .map(|(_, name)| name)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local::scratch::Scratch;

    #[test]
    fn a_server_before_the_file_is_read_from_its_marks() -> io::Result<()> {
        let scratch = Scratch::new("held-marks")?;
        let done = scratch.path().join("done");
        fs::create_dir_all(&done)?;
        fs::write(done.join("localixd"), "localixd-0.5.1-linux-arm64.gz")?;
        fs::write(done.join("node"), "node-v26.14.0-linux-arm64.tar.gz")?;
        fs::write(done.join("ubuntu"), "ubuntu-base-24.04.5-base-arm64.tar.gz")?;
        fs::write(done.join("tools"), "tools-1")?;
        let held = read(scratch.path());
        assert_eq!(held.localixd.as_deref(), Some("0.5.1"));
        assert_eq!(held.node.as_deref(), Some("26.14.0"));
        assert_eq!(held.ubuntu.as_deref(), Some("24.04.5"));
        assert_eq!(held.system.as_deref(), Some("1"));
        Ok(())
    }

    #[test]
    fn a_copied_server_holds_the_pins_and_the_file_wins_over_the_marks() -> io::Result<()> {
        let scratch = Scratch::new("held-copy")?;
        fs::create_dir_all(scratch.path().join("done"))?;
        fs::write(scratch.path().join("done/copy"), "0123456789abcdef")?;
        assert_eq!(
            read(scratch.path()).localixd.as_deref(),
            Some(&*BUILTIN.localixd.version)
        );
        let mut pins = BUILTIN;
        pins.localixd.version = "0.8.1".into();
        copied(scratch.path(), &pins)?;
        assert_eq!(read(scratch.path()).localixd.as_deref(), Some("0.8.1"));
        let refused = Refused {
            version: "0.8.0".to_owned(),
            why: "did not listen".to_owned(),
        };
        change(scratch.path(), |held| held.refused = Some(refused.clone()))?;
        assert_eq!(read(scratch.path()).refused, Some(refused));
        Ok(())
    }

    #[test]
    fn agents_are_read_from_what_their_installers_left() -> io::Result<()> {
        let scratch = Scratch::new("held-agents")?;
        let root = scratch.path().join("r");
        let claude = root.join("usr/local/lib/node_modules/@anthropic-ai/claude-code");
        fs::create_dir_all(&claude)?;
        fs::write(
            claude.join("package.json"),
            r#"{"name":"x","version":"2.1.30"}"#,
        )?;
        for version in ["0.3.0", "0.10.1", "0.9.9"] {
            fs::create_dir_all(root.join("root/.localixd/agents/localix-cli").join(version))?;
        }
        let held = agents(scratch.path(), &root)?;
        assert_eq!(
            held.agents.get(&Agent::Claude).map(String::as_str),
            Some("2.1.30")
        );
        assert_eq!(
            held.agents.get(&Agent::Llx).map(String::as_str),
            Some("0.10.1")
        );
        assert_eq!(held.agents.get(&Agent::Codex), None);
        let text = fs::read_to_string(scratch.path().join(FILE))?;
        assert!(text.contains(r#""claude": "2.1.30""#), "{text}");
        Ok(())
    }
}
