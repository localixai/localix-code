//! The app opened: Localix Code.app from the Finder, Spotlight or the Dock (macOS), or its
//! desktop entry elsewhere. It is the server itself, its window brought to the person at once:
//! with no tab in it yet, their shell in their home. When this build's app runs already, the
//! window is asked of it over its socket instead; one of another build is stopped, and the app
//! takes its place: the person opened this app.

use std::io::Write as _;
use std::path::{Path, PathBuf};

use serde_json::json;

use super::serving;
use crate::client::{Trouble, ask};

/// The app opened: the server run with its window brought to the person. What happened goes
/// to `app.log` in the desk's home, where a person who wonders can read it.
pub(super) fn run() -> u8 {
    crate::server::log_to_home();
    let mut said = vec![];
    let home = std::env::var_os("HOME").map(PathBuf::from);
    match bind_taking_over(&mut said) {
        Ok(crate::server::Binding::Bound(bound)) => {
            said.push("the app serves".into());
            note(&said);
            serving(bound)
        }
        Ok(crate::server::Binding::Running) => {
            let code = present(&mut said, home.as_deref());
            note(&said);
            code
        }
        Err(why) => {
            said.push(format!("the app could not serve: {why}"));
            note(&said);
            1
        }
    }
}

/// How many times a server of another build is stopped for this one, when another starts again
/// in its place before this one could.
const TAKEOVERS: usize = 3;

/// The lock and the socket, taken from a server of another build when one holds them: it is
/// asked to stop, and this app binds as soon as it lets go.
fn bind_taking_over(said: &mut Vec<String>) -> std::io::Result<crate::server::Binding> {
    for _ in 0..TAKEOVERS {
        let bound = crate::server::bind()?;
        let crate::server::Binding::Running = bound else {
            return Ok(bound);
        };
        let notes: crate::client::Notes = std::sync::Arc::new(|_, _| {});
        let other = match crate::client::Client::connect(&notes) {
            Ok(Some(client)) if client.server.build != crate::server::build() => client,
            // This build's, or none that answers: it is asked for the window.
            _ => return Ok(crate::server::Binding::Running),
        };
        said.push(format!(
            "a server of build {} runs: stopped, for this app's",
            other.server.build
        ));
        let _ = other.request("app/quit", json!({}));
        drop(other);
        if let Some(bound) = freed()? {
            return Ok(crate::server::Binding::Bound(bound));
        }
        // One that does not quit when asked (a build that names quitting otherwise) is ended.
        if let Some(pid) = crate::server::holder() {
            said.push(format!("it did not quit when asked: process {pid} ended"));
            // SAFETY: a signal to the process that wrote the lock, in this user's own directory.
            let _ = unsafe { libc::kill(pid, libc::SIGTERM) };
        }
        if let Some(bound) = freed()? {
            return Ok(crate::server::Binding::Bound(bound));
        }
    }
    Ok(crate::server::Binding::Running)
}

/// The lock and the socket once the other server lets go of them, within a few seconds.
fn freed() -> std::io::Result<Option<crate::server::Bound>> {
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    while std::time::Instant::now() < deadline {
        if let crate::server::Binding::Bound(bound) = crate::server::bind()? {
            return Ok(Some(bound));
        }
        crate::backoff(std::time::Duration::from_millis(20));
    }
    Ok(None)
}

/// The window asked of the server that runs already.
fn present(said: &mut Vec<String>, home: Option<&Path>) -> u8 {
    let home = home.unwrap_or_else(|| Path::new("/"));
    let caller = crate::client::Caller {
        project: home.to_path_buf(),
        agent: None,
    };
    let params = caller.with(json!({
        "cwd": home.display().to_string(),
        "env": crate::client::environment(),
    }));
    match ask("window/present", &params) {
        Ok(answer) => {
            said.push(
                answer.value["text"]
                    .as_str()
                    .unwrap_or_default()
                    .to_string(),
            );
            0
        }
        Err(trouble) => {
            let why = match trouble {
                Trouble::Refused(why) | Trouble::Lost(why) => why,
                Trouble::None => "no server answered".into(),
            };
            said.push(format!("the window did not open: {why}"));
            1
        }
    }
}

/// `said` appended to the app's log, each line stamped.
pub(super) fn note(said: &[String]) {
    let file = crate::paths::log();
    let opened = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(file);
    if let Ok(mut file) = opened {
        let stamp = crate::now();
        for line in said {
            let _ = writeln!(file, "{stamp} {line}");
        }
    }
}
