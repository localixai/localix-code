//! A kind of tab that draws itself: a page of its own in a panel, painted whole by frames, acted
//! on by an agent's `window` calls and by what the person does in its page. A kind says
//! everything the window and the desk need of it in one description ([`About`]) and answers
//! through one port ([`Kind`]); neither names a kind, and a kind names neither. The kinds there
//! are are listed once, where the app is put together (`list_kinds` in `start.rs`).

use std::collections::BTreeMap;
use std::sync::Arc;

use serde::Serialize;
use serde_json::Value;

/// What a kind says of itself: read by the tool's schema and guide, the strip, the "+" menu,
/// the shortcuts and the ledger.
#[derive(Debug, PartialEq, Eq)]
pub struct About {
    /// Its name: the `kind` of a call, what the ledger keeps, what the strip draws it as.
    pub id: &'static str,
    /// The letter of its tabs' keys: `m` for `m1`.
    pub letter: char,
    /// What its tab and its command are called.
    pub title: &'static str,
    /// What its tab holds, in a few words: the line under its name in the side.
    pub holds: &'static str,
    /// Its picture: the data of one stroked path on the strip's 16-point grid.
    pub glyph: &'static str,
    /// The fields the tool takes on its tab, each with its JSON Schema.
    pub fields: &'static [(&'static str, &'static str)],
    /// Its topic of the guide (the tool's `guide` action): its first sentence is its line in the
    /// tool's description.
    pub guide: &'static str,
    /// How it is acted on, said after a field it does not take.
    pub instead: &'static str,
    /// What its owner hears when the person closes its tab.
    pub closed: &'static str,
    /// The keys that open it until the person sets their own (`cmd+shift+e`), or none.
    pub keys: &'static str,
    /// Its tabs are documents, as pages are: each opened is a new one, and joins the session it
    /// was opened from (`desk/beside.rs`). Else the project has one tab of it, a tab of its own.
    pub document: bool,
}

impl About {
    /// The id of the command that opens it, as the shortcuts name it.
    pub fn command(&self) -> &'static str {
        self.id
    }

    /// What its key is called in the strip's page.
    pub fn keyed(&self) -> String {
        format!("key new {}", self.id)
    }
}

/// A tab of a kind, as the kind may use it.
pub trait Tab: Send + Sync {
    /// Its key: `m1`.
    fn key(&self) -> &str;
    /// The folder of its project: where what it starts works.
    fn folder(&self) -> &std::path::Path;
    /// Run `frame`, a script, in its page. Nothing is run where no window shows.
    fn paint(&self, frame: &str);
    /// A web address the person followed in it, or one it opens for them: opened in their
    /// Chrome, else their default browser. A tab with no window opens nothing.
    fn follow(&self, url: &str);
    /// `question` put to the person in the window's dialog, the one every question of the app is
    /// asked in: what they gave for its fields when they went on, none when they did not. It
    /// waits for them, however long: never called on a thread that must go on.
    fn ask(&self, question: &Question) -> Option<Given>;
    /// What it shows, as its kind said when it opened ([`Kind::shows`]).
    fn shows(&self) -> Option<&str> {
        None
    }
    /// It shows `shown` now, of its own (a chat: its session), none when nothing yet: kept with
    /// its pane, so it opens again on it after a restart (`kept`).
    fn keep(&self, _shown: Option<&str>) {}
    /// What it showed as it opened again after a restart, or as `keep` last said this run.
    fn kept(&self) -> Option<String> {
        None
    }
    /// The file or folder at `path` moved to the system's Trash, never deleted.
    fn trash(&self, path: &std::path::Path) -> Result<(), String> {
        Err(format!(
            "{} cannot be moved to the Trash from here",
            path.display()
        ))
    }
    /// The file at `path` of its project opened as the person opens one from the Files view.
    fn open_file(&self, _path: &std::path::Path) {}
    /// What the person followed in its page: a file opened as `open_file` does, at line `line`
    /// and column `col` (from 1) when they are named; a folder shown in the side's Files view.
    fn open_at(&self, _path: &std::path::Path, _line: Option<u32>, _col: Option<u32>) {}
    /// Its page is ready for what the desk tells a session's companion ([`Told`]): told it all
    /// now, and what changes from now on, until the tab closes.
    fn ready(&self) {}
    /// What `source` of its session holds now, for a message its page sends. It reads Git or a
    /// terminal: never called on the window's thread.
    fn gather(&self, _source: &Source) -> Result<Gathered, String> {
        Err("this tab attaches no source".into())
    }
    /// What a source's chip leads to, brought in front: the side's Git view of its project, or
    /// its session's terminal.
    fn show(&self, _what: Shown) {}
    /// An operation of its project's Git in the side's words (`{"op":"checkout",...}`), checked,
    /// asked first in the window's dialog where it must be, then done, as the side's Git view's.
    fn git(&self, _words: &str) {}
    /// Text the person copied in its page, put on the system's pasteboard.
    fn copy(&self, _text: &str) {}
    /// A preference of its page's own (`welcome-seen`), kept in the app's settings for every
    /// page, a new one's too.
    fn flag(&self, _key: &str, _value: bool) {}
    /// A turn's changes its page made patches of (`{title, files: [{path, patch, added,
    /// removed}]}`), shown in a tab of its session (`Kind::shows_changes`).
    fn compare(&self, _changes: &Value) {}
    /// The window's tools for the agent its sessions run, granted to this tab: where they are
    /// served and the token they take. None where the window gives agents no tools.
    fn agent_access(&self) -> Option<Access> {
        None
    }
}

/// Where an agent reaches the window's tools (an MCP server's address) and the token it sends:
/// a tab's own, taken back when the tab closes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Access {
    pub url: String,
    pub token: String,
}

/// What the desk tells a session's companion ([`Kind::companion`]) of its session and its
/// project, as it changes, through [`Kind::told`].
#[derive(Debug, Clone, Copy)]
pub enum Told<'a> {
    /// The file in sight in its session, `{path, name, lines, cols, text}` (`lines` and `cols`
    /// each `{start, end}` from 1, both ends in it), or null when no file is.
    Editor(&'a Value),
    /// What it can attach of its session besides files, as one JSON object: `changes`
    /// (`{count, folder}`: how many files Git holds uncommitted, and the project folder's
    /// name), `terminal` (`{title}` of the session's terminal, or null) and `commits` (the
    /// project's newest, each `{sha, subject, when}`).
    Sources(&'a Value),
    /// The pictures of files as one table its page looks a name up in, JSON.
    Icons(&'a str),
    /// The files and folders the person let go over its page, by their whole paths.
    Dropped(&'a [std::path::PathBuf]),
    /// A first message to send in a new session of its own (a board's card run in a chat):
    /// sent once, on its default agent, as soon as it can be.
    Start(&'a str),
    /// A screen of its own to show (`daemon`, the localixd panel), as the person asked from the
    /// window's bar.
    Screen(&'a str),
    /// What the app offers over the composer, as one JSON list of `{id, text, label, url}`:
    /// the whole list each time, empty when it offers nothing.
    Tips(&'a Value),
}

/// What the person gave for a question's fields, by each field's name.
pub type Given = BTreeMap<String, String>;

/// A question a kind's tab puts to the person: a title that asks, a sentence that says what
/// happens, the points of it worth reading first, and what it needs typed.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Question {
    pub title: String,
    pub detail: String,
    /// What the points are, for assistive tools: `What It Does`.
    pub heading: String,
    pub points: Vec<String>,
    pub fields: Vec<Field>,
    /// The button that does it.
    pub yes: String,
    /// It cannot be undone.
    pub danger: bool,
    /// The person asked for it just now, so it takes the keys; one an agent raised does not.
    pub asked: bool,
}

/// One thing a question needs typed.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Field {
    pub name: String,
    /// What is read over it.
    pub label: String,
    /// What stands in it while it is empty.
    pub hint: String,
    /// Shown as dots.
    pub secret: bool,
    /// Going on waits for it.
    pub required: bool,
}

/// What a call on a kind's tab answers: what was done, and its tab as text after.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Said {
    pub report: String,
    pub state: Option<String>,
}

/// A kind of tab. One of it serves every tab of its kind; what a tab shows that another does not
/// is its page's own.
pub trait Kind: Send + Sync {
    fn about(&self) -> &'static About;

    /// Its page, titled `title`: one document under the panels' policy, with no outside resource.
    fn page(&self, title: &str) -> String;

    /// The page it shows once over the whole of the app's first window, before all else: the
    /// app's welcome (`browser/welcome.rs`). None for a kind that has none.
    fn welcome(&self) -> Option<String> {
        None
    }

    /// The first page of a document opened with data already prepared by the desk.
    fn page_for(&self, title: &str, _data: &Value) -> String {
        self.page(title)
    }

    /// The tab's visible title when opened with data prepared by the desk.
    fn title_for(&self, _data: &Value) -> String {
        self.about().title.into()
    }

    /// Its page loaded, at first or again: it is painted whole.
    fn loaded(&self, tab: &Arc<dyn Tab>);

    /// A call of an agent on its tab: `args` as the tool took them.
    fn call(&self, args: &Value, tab: &Arc<dyn Tab>) -> Result<Said, String>;

    /// What the person did in its page, as the page posted it.
    fn posted(&self, body: &str, tab: &Arc<dyn Tab>);

    /// Its tab as an agent reads it.
    fn text(&self) -> String;

    /// It in a few words, for a list of tabs.
    fn summary(&self) -> String;

    /// Its tab `key` closed, by the person or a call: what the kind keeps for that tab (a
    /// program it started, a thread that reads it) ends now.
    fn closed(&self, _key: &str) {}

    /// Its tab is a session's companion: the pane that sits on the right of the session's
    /// centre stack (the chat), rather than a document in that stack. At most one kind is.
    fn companion(&self) -> bool {
        false
    }

    /// What the desk tells its tab of the session it is the companion of, as it changes.
    fn told(&self, _tab: &Arc<dyn Tab>, _told: &Told<'_>) {}

    /// Its page finds in itself: the window's Find, Find Next and Find Previous are its, and it
    /// shows the window's find row (`page::FIND_ROW`, `page::bundled_finding`) above what it
    /// shows and finds there.
    fn finds(&self) -> bool {
        false
    }

    /// The window tool offers it: an agent opens, reads and acts on its tabs. A kind that is the
    /// person's alone (the Store) is left out of the tool's description and schema, and the desk
    /// refuses a call on it that is not the person's.
    fn tooled(&self) -> bool {
        true
    }

    /// Its tabs compare a file of the project with Git: the side's Git view opens one for a
    /// path it picks. At most one kind does.
    fn compares(&self) -> bool {
        false
    }

    /// Its tabs show a turn's changes a chat made patches of (`{title, files}`), with no Git
    /// action: a chat's Open diff and Review all open one. At most one kind does.
    fn shows_changes(&self) -> bool {
        false
    }

    /// What a document tab opened with `data` shows, when opening one with the same again shows
    /// the tab open rather than a new one (a comparison: its file's path). None: each opening is
    /// a new tab. The desk keeps it with the tab, and the tab opens again after a restart with
    /// `{"path": <it>}`.
    fn shows(&self, _data: &Value) -> Option<String> {
        None
    }
}

/// The kinds of this process, in the order they are listed everywhere.
pub fn all() -> Vec<Arc<dyn Kind>> {
    registry::all()
}

/// The kind named `id`.
pub fn named(id: &str) -> Option<Arc<dyn Kind>> {
    all().into_iter().find(|kind| kind.about().id == id)
}

/// The kind whose tabs' keys begin with `letter`, and its place among the kinds.
pub fn lettered(letter: char) -> Option<(usize, Arc<dyn Kind>)> {
    (all().into_iter().enumerate()).find(|(_, kind)| kind.about().letter == letter)
}

/// What each kind says of itself.
pub fn abouts() -> Vec<&'static About> {
    all().iter().map(|kind| kind.about()).collect()
}

/// What each kind the window tool offers says of itself (`Kind::tooled`).
pub fn tooled() -> Vec<&'static About> {
    (all().into_iter())
        .filter(|kind| kind.tooled())
        .map(|kind| kind.about())
        .collect()
}

/// The kinds a person opens a tab of by a command (the window's search, the empty window's
/// list), in their order: every kind but a turn's changes, which only a chat opens.
pub fn person_opens() -> Vec<&'static About> {
    (all().into_iter())
        .filter(|kind| !kind.shows_changes())
        .map(|kind| kind.about())
        .collect()
}

/// The kinds a person opens a tab of from the Create menu, in their order: not the companion
/// (the chat has its own line there), not a comparison (the side's Git view opens one) and not
/// a turn's changes (a chat opens those).
pub fn opened_from_create() -> Vec<&'static About> {
    (all().into_iter())
        .filter(|kind| !kind.companion() && !kind.compares() && !kind.shows_changes())
        .map(|kind| kind.about())
        .collect()
}

/// What the kind whose tab is a session's companion ([`Kind::companion`]) says of itself.
pub fn companion() -> Option<&'static About> {
    (all().into_iter())
        .find(|kind| kind.companion())
        .map(|kind| kind.about())
}

/// The letters of the keys of the tabs the window has without any kind listed: a page, a
/// terminal, the settings, a board and a file.
const TAKEN: &str = "wtsbf";

/// These are the kinds, from now on; in the running app the first list given stays. A kind whose
/// keys could be read as another tab's is not listed: its tab could never be shown.
pub fn install(kinds: Vec<Arc<dyn Kind>>) {
    registry::install(distinct(kinds));
}

/// `kinds` without those whose keys' letter is no lowercase letter, is a tab's the window always
/// had, or is that of a kind listed before it.
fn distinct(kinds: Vec<Arc<dyn Kind>>) -> Vec<Arc<dyn Kind>> {
    let mut letters = String::from(TAKEN);
    (kinds.into_iter())
        .filter(|kind| {
            let about = kind.about();
            let own = about.letter.is_ascii_lowercase() && !letters.contains(about.letter);
            if own {
                letters.push(about.letter);
            } else {
                log::error!(
                    "kind {}: its keys' letter {} is taken",
                    about.id,
                    about.letter
                );
            }
            own
        })
        .collect()
}

mod sources;
pub use sources::{ChangeScope, Gathered, Shown, Source};

/// The kinds as the running app holds them (listed once), and under test (each thread its own).
#[cfg(not(test))]
mod registry;
#[cfg(test)]
#[path = "kind/registry_testing.rs"]
mod registry;

#[cfg(test)]
pub mod testing;
#[cfg(test)]
#[path = "kind_tests.rs"]
mod tests;
