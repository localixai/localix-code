//! Settings' localixd: which copy the chats speak to (its version, where it is from, its path),
//! the one the person chose instead, and the agents it can run on this machine, each with what it
//! needs when it cannot. The agents are read by asking that copy (`localixd harnesses --json`,
//! on the login shell's `PATH` as a chat's link has it) on a thread as Settings opens and when the
//! person asks again; the last answer is kept, so Settings opened again shows it at once.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde_json::{Value, json};

use crate::update::DaemonTold as Told;

/// How long `localixd harnesses --json` may take: it checks each agent's command.
const ASKED_MOST: Duration = Duration::from_secs(20);

/// The agents as the last read found them: none before the first answer.
static AGENTS: Mutex<Option<Result<Vec<Value>, String>>> = Mutex::new(None);

/// Whether a read runs: one at a time, and the page shows it.
static READING: AtomicBool = AtomicBool::new(false);

/// A read begins; false when one already runs.
pub(super) fn begin_reading() -> bool {
    !READING.swap(true, Ordering::AcqRel)
}

/// The read ended, or never began.
pub(super) fn end_reading() {
    READING.store(false, Ordering::Release);
}

/// The section's data for the page (`D(...)`): the copy in use, the one chosen, the agents.
pub(super) fn section(told: &Told, chosen: Option<&str>) -> Value {
    let reading = READING.load(Ordering::Acquire);
    let used = told.used.as_ref();
    let agents = crate::lock(&AGENTS).clone();
    json!({
        "version": used.and_then(|used| used.version).map(|version| version.to_string()),
        "from": used.map(|used| used.from.words()),
        "path": used.map(|used| shown(&used.program)),
        "program": used.map(|used| used.program.display().to_string()),
        "chosen": chosen,
        "failed": told.failed,
        "agents": agents.as_ref().and_then(|agents| agents.as_ref().ok()),
        "agents_failed": agents.and_then(Result::err),
        "reading": reading,
    })
}

/// `path` as the person reads it: their home as `~`.
fn shown(path: &Path) -> String {
    let home = std::env::var_os("HOME").map(PathBuf::from);
    match home.and_then(|home| path.strip_prefix(home).ok().map(Path::to_path_buf)) {
        Some(under) => format!("~/{}", under.display()),
        None => path.display().to_string(),
    }
}

/// The agents `program` can run here, asked now and kept; why not, when it did not answer or
/// there is no localixd. The read ends with it.
pub(super) fn read_agents(program: Option<&Path>, path: Option<&std::ffi::OsStr>) {
    let read = match program {
        Some(program) => {
            ask(program, &["harnesses", "--json"], path).and_then(|out| agents_of(&out))
        }
        None => Err("No localixd yet: a chat installs it as it opens.".into()),
    };
    *crate::lock(&AGENTS) = Some(read);
    end_reading();
}

/// `program`'s shared daemon stopped (`localixd stop`), so the next chat starts it anew; the
/// chats open now link again by themselves.
pub(super) fn stop(program: &Path) {
    if let Err(why) = ask(program, &["stop"], None) {
        log::warn!("settings: localixd stop: {why}");
    }
}

/// What `program args` prints, within [`ASKED_MOST`].
fn ask(program: &Path, args: &[&str], path: Option<&std::ffi::OsStr>) -> Result<Vec<u8>, String> {
    crate::update::ask_localixd(program, args, path, ASKED_MOST)
}

/// Each agent of localixd's list: its name and, in the person's words, whether it runs here.
pub(super) fn agents_of(out: &[u8]) -> Result<Vec<Value>, String> {
    let listed: Vec<Value> = serde_json::from_slice(out).map_err(|why| why.to_string())?;
    Ok(listed
        .iter()
        .map(|agent| {
            let name = agent["name"]
                .as_str()
                .or_else(|| agent["id"].as_str())
                .unwrap_or("?");
            let (says, ok) = state_words(&agent["state"]);
            json!({ "id": agent["id"], "name": name, "says": says, "ok": ok })
        })
        .collect())
}

/// What an agent's state is, in a few words, and whether it runs.
fn state_words(state: &Value) -> (String, bool) {
    let text = |key: &str| state[key].as_str().unwrap_or("?").to_string();
    match state["kind"].as_str() {
        Some("ready") => ("Ready".into(), true),
        Some("outdated") => (
            format!("Version {}, older than {}", text("found"), text("tested")),
            true,
        ),
        Some("missing") => (
            format!("Needs {}, which is not installed", text("command")),
            false,
        ),
        Some("unsupported") => ("Speaks an ACP version localixd does not".into(), false),
        _ => ("Unknown".into(), false),
    }
}

#[cfg(test)]
#[path = "localixd_settings_tests.rs"]
mod tests;
