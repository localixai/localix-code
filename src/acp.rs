//! The chat: a kind of tab that draws itself (`crate::kind`), the window's way to a
//! person's coding agents. It speaks the Agent Client Protocol to `localixd acp`, which puts every
//! agent the person added (Claude Code, Codex, any ACP agent) behind one endpoint. The page is the
//! ACP client (page.js): it lists the project's sessions, starts and opens them, sends prompts and
//! answers the agent's questions; the tab carries its lines to a `localixd acp` of its own, started
//! in the project's folder (pipe.rs), and hands back what localixd says.

mod page;
mod pipe;

use std::collections::HashMap;
use std::ffi::OsString;
use std::path::Path;
use std::sync::{Arc, Mutex, Weak};

use serde_json::{Value, json};

use crate::kind::{About, Kind, Said, Tab};
use pipe::{Pipe, Said as Heard};

/// What the agent's tab says of itself, read without opening it (the guide's topic `chat`).
pub static ABOUT: About = About {
    id: "chat",
    letter: 'c',
    title: "Chat",
    holds: "Your coding agents, through localixd",
    glyph: "M3 4.5h10v6.5H8l-3 2.5V11H3zM6 7.5h.01M8 7.5h.01M10 7.5h.01",
    fields: &[],
    guide: "Your coding agents (Claude Code, Codex, any ACP agent) in one tab, through localixd: \
            the project's sessions, a conversation with each, the tools it runs and the \
            questions it asks. The tab is the person's: it takes no call.",
    instead: "The chat is the person's: it takes no call.",
    closed: "The person closed the chat.",
    keys: "cmd+shift+k",
    document: true,
};

/// One tab's link to localixd.
struct Link {
    pipe: Pipe,
}

/// The agent's tabs: each its own `localixd acp`, by the tab's key.
#[derive(Clone)]
pub struct Agents {
    /// The person's login shell's `PATH`, once the app has learnt it: localixd is looked for there.
    login_path: fn() -> Option<OsString>,
    links: Arc<Mutex<HashMap<String, Link>>>,
}

impl Agents {
    /// The agents of the app, finding localixd on `login_path` (an app started from the Finder
    /// has only the system's folders on its own PATH).
    pub fn open(login_path: fn() -> Option<OsString>) -> Arc<Self> {
        Arc::new(Self {
            login_path,
            links: Arc::default(),
        })
    }

    /// localixd, looked for as each link starts, so one installed while the app runs is found:
    /// `LLXTERM_LOCALIXD`, else on the login shell's `PATH`, the app's own, then `~/.local/bin`,
    /// where its install.sh puts it.
    fn localixd(path: &Option<OsString>) -> Option<OsString> {
        if let Some(named) = std::env::var_os("LLXTERM_LOCALIXD") {
            return Some(named);
        }
        let home = std::env::var_os("HOME").map(std::path::PathBuf::from);
        let paths = [path.clone(), std::env::var_os("PATH")];
        find_localixd(&paths, home.as_deref())
    }

    /// A new link for `tab`, in place of the one it had: what localixd says is painted into it.
    fn connect(&self, tab: &Arc<dyn Tab>) {
        let agents = self.clone();
        let waiting = Arc::downgrade(tab);
        let asked = std::thread::Builder::new()
            .name("chat-login-path".into())
            .spawn(move || {
                let path = crate::agents::login_path()
                    .map(OsString::from)
                    .or_else(agents.login_path);
                if let Some(tab) = waiting.upgrade() {
                    agents.connect_on(&tab, &path);
                }
            });
        if let Err(why) = asked {
            let said =
                json!({"missing": false, "why": format!("Could not read the login PATH: {why}")});
            tab.paint(&page::frame("failed", &said.to_string()));
        }
    }

    fn connect_on(&self, tab: &Arc<dyn Tab>, path: &Option<OsString>) {
        let painted = Arc::downgrade(tab);
        let heard = move |said: Heard| {
            let Some(tab) = Weak::upgrade(&painted) else {
                return;
            };
            match said {
                Heard::Message(message) => tab.paint(&page::frame("recv", &message)),
                Heard::Closed => tab.paint(&page::frame("closed", "null")),
            }
        };
        let key = tab.key().to_string();
        // The old one ends first: its last words would be read as the new one's.
        drop(crate::lock(&self.links).remove(&key));
        let Some(localixd) = Self::localixd(path) else {
            let said = json!({ "missing": true, "why": "localixd is not installed" });
            tab.paint(&page::frame("failed", &said.to_string()));
            return;
        };
        match Pipe::start(&localixd, tab.folder(), path.as_deref(), heard) {
            Ok(pipe) => {
                crate::lock(&self.links).insert(key, Link { pipe });
                tab.paint(&page::frame("begun", &page::begun(tab.folder())));
            }
            Err(why) => {
                let said =
                    json!({ "missing": false, "why": format!("localixd did not start: {why}") });
                tab.paint(&page::frame("failed", &said.to_string()));
            }
        }
    }
}

impl Kind for Agents {
    fn about(&self) -> &'static About {
        &ABOUT
    }

    fn page(&self, title: &str) -> String {
        page::page(title)
    }

    fn loaded(&self, tab: &Arc<dyn Tab>) {
        // A page loaded again has forgotten its sessions: it starts over, on a link of its own.
        self.connect(tab);
    }

    fn call(&self, _args: &Value, _tab: &Arc<dyn Tab>) -> Result<Said, String> {
        Err(ABOUT.instead.to_string())
    }

    fn posted(&self, body: &str, tab: &Arc<dyn Tab>) {
        // The page's own asks, beside the messages it relays: link again, or open a web address
        // in the person's browser (a link in an answer, the place localixd is installed from).
        if body == "\"relink\"" {
            self.connect(tab);
            return;
        }
        if let Some(address) = web_address(body) {
            if let Err(why) = std::process::Command::new("/usr/bin/open")
                .arg(&address)
                .spawn()
            {
                log::warn!("{}: {address} not opened: {why}", tab.key());
            }
            return;
        }
        let sent = crate::lock(&self.links)
            .get(tab.key())
            .map(|link| link.pipe.send(body));
        match sent {
            Some(Ok(())) => {}
            Some(Err(why)) => log::warn!("{}: not sent to localixd: {why}", tab.key()),
            None => log::warn!("{}: no link to localixd", tab.key()),
        }
    }

    fn text(&self) -> String {
        "The person's conversation with their coding agents.".to_string()
    }

    fn summary(&self) -> String {
        let open = crate::lock(&self.links).len();
        format!("{open} linked to localixd")
    }
}

/// The web address in the page's `{"open": "https://…"}`, and only a web one.
fn web_address(body: &str) -> Option<String> {
    let asked: Value = serde_json::from_str(body).ok()?;
    let address = asked.get("open")?.as_str()?;
    let url = url::Url::parse(address).ok()?;
    matches!(url.scheme(), "https" | "http").then(|| url.to_string())
}

/// The first `localixd` in the folders of `paths`, in order, else in `~/.local/bin`.
fn find_localixd(paths: &[Option<OsString>], home: Option<&Path>) -> Option<OsString> {
    let listed = paths.iter().flatten().flat_map(std::env::split_paths);
    let installed = home.map(|home| home.join(".local/bin"));
    (listed.chain(installed))
        .map(|dir| dir.join("localixd"))
        .find(|file| file.is_file())
        .map(std::path::PathBuf::into_os_string)
}

#[cfg(test)]
#[path = "acp_tests.rs"]
mod tests;
