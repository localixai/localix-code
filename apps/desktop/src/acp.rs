//! The chat: a kind of tab that draws itself (`crate::kind`), the window's way to a
//! person's coding agents. It speaks the Agent Client Protocol to `localixd acp`, which puts every
//! agent the person added (Claude Code, Codex, any ACP agent) behind one endpoint. The page is the
//! ACP client (`ui/chat`): it lists sessions, starts and opens them, sends prompts and
//! answers the agent's questions; the tab carries its lines to a `localixd acp` of its own, started
//! in the project's folder (pipe.rs), and hands back what localixd says.
//!
//! Which localixd a link starts is the updater's (`crate::update::Daemon`): found where the
//! person keeps it, else installed as the link starts, the page told "installing" meanwhile.
//!
//! The page's own asks (`{"llx": …}`: a file it names opened, which paths are there, what a
//! source it attached holds, a source's chip followed) are the window's and never reach localixd
//! (asks.rs); so is `update`, a problem's Install for a localixd too old for the chat: the copy
//! the app keeps brought up to date at once and linked again, or the page told `newest` when no
//! release is newer; what the desk tells a session's companion (the file in sight and its selection,
//! the sources it can attach, files let go over the page, the pictures of files) is painted as
//! the page's frames, from the link's `begun` on.
//!
//! A tab's link lives while the tab does: a new one takes its place as the page loads again, and
//! it ends as the tab closes (`Kind::closed`) or goes. The chat a tab shows is kept with it (the
//! page's `keep`), and a link begins on it (`kept`): the tab opens again on its chat after a
//! reload or a restart, never on a new one of its own. localixd's `acp` ending on purpose (its
//! shared daemon retired after an update, or was stopped) is linked again at once, the page told
//! to open the chat it had; any other end is told to the page as a failure. Links are numbered in the order they began,
//! and every frame says its link, so the page drops what an ended link said late.

mod asks;
mod page;
mod pipe;

use std::collections::HashMap;
use std::ffi::OsString;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use crate::kind::{About, Kind, Said, Tab, Told};
use crate::update::{Daemon, DaemonUpdated, Version};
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

/// How long a link must have lived for its end on purpose to be linked again at once: one that
/// ends so sooner would end so again, and is told as a failure instead.
const AGAIN_AFTER: Duration = Duration::from_secs(10);

/// Whether a link that ended (`clean`: on purpose) after `lived` is linked again at once.
fn link_again(clean: bool, lived: Duration) -> bool {
    clean && lived >= AGAIN_AFTER
}

/// One tab's link to localixd.
struct Link {
    pipe: Arc<Pipe>,
    /// Ended: what its localixd still says is painted nowhere.
    ended: Arc<AtomicBool>,
    /// The tab it paints: a link whose tab is gone is none.
    tab: Weak<dyn Tab>,
}

impl Drop for Link {
    fn drop(&mut self) {
        // Said first, so its reader paints nothing more; its localixd ends with the last `pipe`.
        self.ended.store(true, Ordering::SeqCst);
    }
}

/// The agent's tabs: each its own `localixd acp`, by the tab's key.
#[derive(Clone)]
pub struct Agents {
    /// Reads the person's login shell's `PATH` for each connection.
    login_path: fn() -> Option<OsString>,
    /// Finds localixd, and installs it where it is missing.
    daemon: Arc<Daemon>,
    links: Arc<Mutex<HashMap<String, Link>>>,
    /// The number of the last link begun.
    last: Arc<AtomicU64>,
}

impl Agents {
    /// The agents of the app, finding localixd on `login_path` (an app started from the Finder
    /// has only the system's folders on its own PATH, which is never looked in).
    pub fn open(login_path: fn() -> Option<OsString>) -> Arc<Self> {
        Self::with(login_path, Arc::clone(crate::update::localixd()))
    }

    /// The agents of the app, localixd found and installed by `daemon`.
    pub(crate) fn with(login_path: fn() -> Option<OsString>, daemon: Arc<Daemon>) -> Arc<Self> {
        Arc::new(Self {
            login_path,
            daemon,
            links: Arc::default(),
            last: Arc::default(),
        })
    }

    /// A new link for `tab`, in place of the one it had: what localixd says is painted into it.
    /// `again`: in place of one that ended on purpose, so the page opens the chat it had.
    fn connect(&self, tab: &Arc<dyn Tab>, again: bool) {
        let agents = self.clone();
        let waiting = Arc::downgrade(tab);
        let asked = std::thread::Builder::new()
            .name("chat-login-path".into())
            .spawn(move || {
                let path = (agents.login_path)();
                if let Some(tab) = waiting.upgrade() {
                    agents.connect_on(&tab, &path, again);
                }
            });
        if let Err(why) = asked {
            let said =
                json!({"missing": false, "why": format!("Could not read the login PATH: {why}")});
            let link = self.last.fetch_add(1, Ordering::SeqCst) + 1;
            tab.paint(&page::frame("failed", &said.to_string(), link));
        }
    }

    fn connect_on(&self, tab: &Arc<dyn Tab>, path: &Option<OsString>, again: bool) {
        let link = self.last.fetch_add(1, Ordering::SeqCst) + 1;
        let ended = Arc::new(AtomicBool::new(false));
        let (painted, quiet) = (Arc::downgrade(tab), Arc::clone(&ended));
        let (agents, began) = (self.clone(), Instant::now());
        let heard = move |said: Heard| {
            let Some(tab) = Weak::upgrade(&painted).filter(|_| !quiet.load(Ordering::SeqCst))
            else {
                return;
            };
            match said {
                Heard::Messages(messages) => tab.paint(&page::batch(&messages, link)),
                Heard::Closed { clean } if link_again(clean, began.elapsed()) => {
                    agents.connect(&tab, true);
                }
                Heard::Closed { clean } => {
                    let said = json!({ "crashed": !clean });
                    tab.paint(&page::frame("closed", &said.to_string(), link));
                }
            }
        };
        let key = tab.key().to_string();
        // The old one ends first, and out of the lock: its child is waited for as it ends.
        drop(self.take(|at, held| at == key || held.tab.strong_count() == 0));
        // Looked for as each link starts, so one installed while the app runs is found; where
        // there is none it is installed now, which may take a while: this is a thread of its own.
        let installing = |version: Option<Version>| {
            let said = json!({ "version": version.map(|version| version.to_string()) });
            tab.paint(&page::frame("installing", &said.to_string(), link));
        };
        let localixd = match self.daemon.ready(path.as_deref(), &installing) {
            Ok(found) => {
                // A chat opening is a moment to look for a newer one of the copy the app keeps;
                // what it installs is taken up as this link's daemon retires.
                if found.from == crate::update::Origin::Kept {
                    self.daemon.update_soon();
                }
                found.program
            }
            Err(why) => {
                let command = crate::update::INSTALL;
                let said = json!({ "missing": true, "why": why, "command": command });
                tab.paint(&page::frame("failed", &said.to_string(), link));
                return;
            }
        };
        match Pipe::start(localixd.as_os_str(), tab.folder(), path.as_deref(), heard) {
            Ok(pipe) => {
                let held = Link {
                    pipe: Arc::new(pipe),
                    ended,
                    tab: Arc::downgrade(tab),
                };
                let replaced = crate::lock(&self.links).insert(key, held);
                drop(replaced);
                tab.paint(&page::frame(
                    "begun",
                    &page::begun(
                        tab.folder(),
                        again,
                        tab.kept().as_deref(),
                        tab.agent_access().as_ref(),
                    ),
                    link,
                ));
                // What the desk tells a session's companion comes after, so the page has it
                // with the link that began.
                tab.ready();
            }
            Err(why) => {
                let said =
                    json!({ "missing": false, "why": format!("localixd did not start: {why}") });
                tab.paint(&page::frame("failed", &said.to_string(), link));
            }
        }
    }

    /// The copy of localixd the app keeps brought up to date now, on a thread of its own, as a
    /// chat's Install asks for a localixd too old for it: linked again once a newer one is in
    /// place (or none is kept, so the link installs it), the page told `newest` when no release
    /// is newer. A failure is Settings' to tell, as the update check's is; the link begins again.
    fn update(&self, tab: &Arc<dyn Tab>) {
        let (agents, waiting) = (self.clone(), Arc::downgrade(tab));
        let updating = std::thread::Builder::new()
            .name("chat-update".into())
            .spawn(move || {
                let updated = agents.daemon.update();
                let Some(tab) = waiting.upgrade() else {
                    return;
                };
                match updated {
                    DaemonUpdated::Newest(version) => {
                        log::info!("localixd {version} is the latest release: nothing to install");
                        tab.paint(&page::told("newest", "{}"));
                    }
                    DaemonUpdated::Failed(why) => {
                        log::warn!("localixd: {why}");
                        agents.connect(&tab, false);
                    }
                    DaemonUpdated::Installed(_) | DaemonUpdated::NotKept => {
                        agents.connect(&tab, false);
                    }
                }
            });
        if let Err(why) = updating {
            log::warn!("localixd: not updated (no thread: {why})");
        }
    }

    /// The links `which` picks, taken out: the caller drops them once the lock is let go.
    fn take(&self, which: impl Fn(&str, &Link) -> bool) -> Vec<Link> {
        let mut links = crate::lock(&self.links);
        let keys: Vec<String> = (links.iter())
            .filter(|(key, link)| which(key, link))
            .map(|(key, _)| key.clone())
            .collect();
        keys.iter().filter_map(|key| links.remove(key)).collect()
    }
}

impl Kind for Agents {
    fn about(&self) -> &'static About {
        &ABOUT
    }

    fn page(&self, title: &str) -> String {
        page::page(title)
    }

    fn welcome(&self) -> Option<String> {
        Some(page::welcome())
    }

    fn loaded(&self, tab: &Arc<dyn Tab>) {
        // A page loaded again has forgotten its sessions: it starts over, on a link of its own.
        self.connect(tab, false);
    }

    fn call(&self, _args: &Value, _tab: &Arc<dyn Tab>) -> Result<Said, String> {
        Err(ABOUT.instead.to_string())
    }

    fn posted(&self, body: &str, tab: &Arc<dyn Tab>) {
        // The page's own asks, beside the messages it relays: of the window (`llx`), link
        // again, update localixd, or follow a web address (a link in an answer, the place localixd is installed
        // from) in the person's Chrome.
        if let Some(ask) = asks::read(body) {
            asks::answer(ask, tab);
            return;
        }
        if body == "\"relink\"" {
            self.connect(tab, false);
            return;
        }
        if body == "\"update\"" {
            self.update(tab);
            return;
        }
        if let Some(address) = web_address(body) {
            tab.follow(&address);
            return;
        }
        // The pipe is taken out of the lock before it is written to: no other tab waits on it.
        let pipe = (crate::lock(&self.links).get(tab.key())).map(|link| Arc::clone(&link.pipe));
        match pipe.map(|pipe| pipe.send(body)) {
            Some(Ok(())) => {}
            Some(Err(why)) => log::warn!("{}: not sent to localixd: {why}", tab.key()),
            None => log::warn!("{}: no link to localixd", tab.key()),
        }
    }

    fn text(&self) -> String {
        "The person's conversation with their coding agents.".to_string()
    }

    fn summary(&self) -> String {
        let links = crate::lock(&self.links);
        let open = (links.values())
            .filter(|link| link.tab.strong_count() > 0)
            .count();
        format!("{open} linked to localixd")
    }

    fn closed(&self, key: &str) {
        drop(self.take(|at, held| at == key || held.tab.strong_count() == 0));
    }

    fn companion(&self) -> bool {
        // The chat sits on the right of a session's centre stack.
        true
    }

    fn finds(&self) -> bool {
        // A conversation is read: the window's Find searches its words (`page::bundled_finding`).
        true
    }

    fn told(&self, tab: &Arc<dyn Tab>, told: &Told<'_>) {
        let frame = match told {
            Told::Editor(editor) => page::told("editor", &editor.to_string()),
            Told::Sources(sources) => page::told("sources", &sources.to_string()),
            Told::Icons(table) => page::told("icons", table),
            Told::Dropped(paths) => {
                let paths: Vec<String> = paths.iter().map(|p| p.display().to_string()).collect();
                page::told("dropped", &json!({ "paths": paths }).to_string())
            }
            Told::Start(prompt) => page::told("start", &json!({ "prompt": prompt }).to_string()),
            Told::Screen(screen) => page::told("show", &json!({ "screen": screen }).to_string()),
            Told::Tips(tips) => page::told("tips", &tips.to_string()),
        };
        tab.paint(&frame);
    }
}

/// The web address in the page's `{"open": "https://…"}`, and only a web one.
fn web_address(body: &str) -> Option<String> {
    let asked: Value = serde_json::from_str(body).ok()?;
    let address = asked.get("open")?.as_str()?;
    let url = url::Url::parse(address).ok()?;
    matches!(url.scheme(), "https" | "http").then(|| url.to_string())
}

#[cfg(test)]
#[path = "acp_tests.rs"]
mod tests;
