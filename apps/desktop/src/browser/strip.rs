//! The strip along the top of the one window, and the tabs: the terminal sessions' screens,
//! files, the board and the chats, the one shown marked. The person switches with a click and
//! closes one with its ×; the page says which as one short message, read as data. Titles are
//! what commands say, so they reach the page as JSON and are set as text. With the tabs
//! of several projects in it (one window, several sessions), a row of the projects goes in the
//! strip, and the tabs listed are the shown project's.
//!
//! The tabs are a column on the window's left (the side), the same page in a view of its own,
//! which the person slides shut and open; where the pages lie in a column (GTK), a row of them
//! under the strip.

mod history;
mod input;
mod made;
mod marks;

pub use made::made;
use made::{MADE, made_of};

pub(super) use history::{Row, State, menu};
pub(super) use input::{Click, Finding, Keyed, Seek, Seeking, Tool, Under, click, moved, naming};
pub(super) use marks::Marks;
pub use marks::Working;

use serde_json::json;

use super::agents;
use super::file_icons;

/// The bar's height, in points: the window's buttons, the open projects, where the shown tab is,
/// and the window's own buttons (a compact unified toolbar's, frame_macos.rs).
pub(super) const BAR: f64 = 38.0;
/// A pane's second row, in points (`--pane-tools`): the side's band over its list, a
/// comparison's head over its lines.
pub(super) const TOOLS: f64 = 40.0;
/// The tabs' row under the bar, in points, where there is no side.
const ROW: f64 = 32.0;
/// The status bar along the window's bottom, in points: the project's branch and changes, the
/// agents at work, Settings and a terminal in one click (`html[data-part=status]`).
pub(super) const STATUS: f64 = 24.0;
/// The documents' row over a session's documents, in points: the same row of tabs.
pub(super) const DOCS: f64 = ROW;
/// The strip's height, in points, where the tabs are a row under the toolbar (no side).
pub(super) const HEIGHT: f64 = BAR + ROW;
/// The side's width while it is open, in points, until the person drags it wider or narrower:
/// the tabs listed down the window's left.
pub(super) const SIDE: f64 = 248.0;
/// The side shut: a rail of the tabs' pictures, its button where it was.
pub(super) const RAIL: f64 = 52.0;
/// The narrowest and widest the person can drag the side; never more than half the window.
pub(super) const SIDE_MIN: f64 = 200.0;
pub(super) const SIDE_MAX: f64 = 480.0;

/// The widest the side may be in a window `window` points wide (none: in any window):
/// `SIDE_MAX`, held to half the window, never under `SIDE_MIN`.
pub(super) fn side_widest(window: Option<f64>) -> f64 {
    window
        .map_or(SIDE_MAX, |window| SIDE_MAX.min(window / 2.0))
        .max(SIDE_MIN)
}

/// A width the side is given (dragged, or kept from another window), held between `SIDE_MIN`
/// and the widest it may be in `window`.
pub(super) fn side_held(width: f64, window: Option<f64>) -> f64 {
    width.clamp(SIDE_MIN, side_widest(window))
}

/// Panels past this id are boards: board `b1` is panel `BOARD + 1`, a terminal's screen is its
/// session's id.
pub const BOARD: u32 = 1 << 24;
/// Panels past this id are files being edited: file `f1` is panel `FILE + 1`.
pub const FILE: u32 = 1 << 25;
/// The panel of the window's own Settings, a tab like a terminal's (`s1`): the place between the
/// terminals and the boards.
pub(super) const SETTINGS: u32 = BOARD;
/// A tab: a panel, by its id: a terminal session's screen, a board, a file being edited, a chat
/// or the Settings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(super) struct Key(pub(super) u32);

impl Key {
    pub(super) fn name(self) -> String {
        match self {
            Key(id) if id > MADE => made::key(id),
            Key(id) if id > FILE => format!("f{}", id - FILE),
            Key(id) if id > BOARD => format!("b{}", id - BOARD),
            Key(SETTINGS) => "s1".to_string(),
            Key(id) => format!("t{id}"),
        }
    }

    /// What the strip draws it as: `web`, `term`, `board`, `file` or `settings`.
    pub(super) fn kind(self) -> &'static str {
        match self {
            Key(id) if id > MADE => made_of(id).map_or("term", |(about, _)| about.id),
            Key(id) if id > FILE => "file",
            Key(id) if id > BOARD => "board",
            Key(SETTINGS) => "settings",
            Key(_) => "term",
        }
    }

    pub(super) fn parse(text: &str) -> Option<Self> {
        let (kind, id) = text.split_at_checked(1)?;
        let id: u32 = id
            .parse()
            .ok()
            .filter(|_| id.bytes().all(|b| b.is_ascii_digit()))?;
        match kind {
            "t" if id < BOARD => Some(Key(id)),
            "s" if id == 1 => Some(Key(SETTINGS)),
            "b" if id > 0 && id < FILE - BOARD => Some(Key(BOARD + id)),
            "f" if id > 0 && id < MADE - FILE => Some(Key(FILE + id)),
            made => {
                let (at, _) = crate::kind::lettered(made.chars().next()?)?;
                self::made(at, id).map(Key)
            }
        }
    }
}

/// The file a tab of `kind` shows, whose picture the tree gives it: a file in the editor by the
/// path it shows, a comparison (`compares`) by the file its title names before " · ".
fn shown_file(kind: &str, compares: bool, detail: &str, title: &str) -> Option<String> {
    match kind {
        "file" => (detail.rsplit('/').next())
            .filter(|name| !name.is_empty())
            .or(Some(title))
            .map(str::to_owned),
        _ if compares => (title.split(" · ").next())
            .filter(|name| !name.is_empty())
            .map(str::to_owned),
        _ => None,
    }
}

/// A tab as the strip lists it.
pub(super) struct Item {
    pub key: Key,
    pub title: String,
    /// A browser tab's page, or what a terminal's program says it is doing.
    pub detail: String,
    /// The project it was opened for, as the app names it.
    pub group: String,
    /// The coding agent a terminal runs in front (offer.rs), when it is known.
    pub agent: Option<&'static str>,
    /// What waits for the person in it, and what its program says it is at work on.
    pub marks: Marks,
    /// A session's document: the tab that stands for its session in the lists (session.rs).
    /// It is a tab of the documents' row, not of the side.
    pub of: Option<String>,
    pub work: Option<i64>,
    /// A work session's name, as the person gave it.
    pub named: Option<String>,
}

/// `items` with each group's together, the groups in the order they first appear.
pub(super) fn by_group<T>(mut items: Vec<T>, group: impl Fn(&T) -> &str) -> Vec<T> {
    let mut order: Vec<String> = vec![];
    for item in &items {
        if !order.iter().any(|seen| seen == group(item)) {
            order.push(group(item).to_string());
        }
    }
    items.sort_by_key(|item| order.iter().position(|seen| seen == group(item)));
    items
}

/// The projects as the switcher shows them: the one shown (its key), and each one the window
/// knows with whether something happened in it out of sight.
pub(super) struct Projects<'a> {
    pub shown: &'a str,
    pub places: Vec<(&'a super::Place, bool)>,
}

/// The call that draws the strip: the tabs in order, each with its project's key (the page lists
/// the shown project's, and the window's own), and the one shown; the projects, for the
/// switcher. `side`: whether the tabs' column is open, none where the window has no side (its
/// tabs are a row under the strip).
pub(super) fn script(
    items: &[Item],
    shown: Key,
    side: Option<bool>,
    projects: &Projects<'_>,
) -> String {
    let tabs: Vec<_> = items
        .iter()
        .map(|item| {
            let kind = item.key.kind();
            let empty = match kind {
                "board" => "Board",
                "file" => "File",
                "term" | "settings" => "Terminal",
                made => crate::kind::named(made).map_or("Tab", |kind| kind.about().title),
            };
            let title = item.title.trim();
            let title = if title.is_empty() { empty } else { title };
            let mut tab =
                json!({"key": item.key.name(), "kind": kind, "title": title, "detail": item.detail});
            if let Some(id) = item.work {
                let named = item.named.as_deref().map(str::trim).filter(|named| !named.is_empty());
                tab["work"] = json!(named.map_or_else(|| format!("Work Session {id}"), str::to_string));
                tab["session"] = json!(id);
            }
            // A terminal that runs a coding agent shows the agent's mark and name: the one in
            // front (typed in its shell too), else the one it was opened with.
            let running = item.agent.and_then(|id| agents::AGENTS.iter().find(|a| a.id == id));
            let agent = (kind == "term")
                .then(|| running.or_else(|| title.rsplit(" · ").next().and_then(agents::of_command)))
                .flatten();
            if let Some(agent) = agent {
                tab["agent"] = json!(agent.id);
                tab["name"] = json!(agent.name);
            }
            marks::mark(&mut tab, &item.marks);
            let compares = crate::kind::named(kind).is_some_and(|made| made.compares());
            if let Some(file) = shown_file(kind, compares, &item.detail, title) {
                tab["picture"] = json!(file_icons::of(&file));
            }
            tab["group"] = json!(item.group);
            if let Some(of) = &item.of {
                tab["of"] = json!(of);
            }
            tab
        })
        .collect();
    let places: Vec<_> = (projects.places.iter())
        .map(|(place, marked)| {
            json!({"key": place.key, "name": place.name, "marked": marked,
                "folder": place.folder.display().to_string()})
        })
        .collect();
    format!(
        "S({})",
        json!({"tabs": tabs, "shown": shown.name(), "side": side,
            "project": projects.shown, "places": places})
    )
}

/// The call that draws the documents' row: the documents of the session shown, in their order,
/// and the one in sight.
pub(super) fn docs(row: Option<(Key, &[Key])>) -> String {
    let row = row.map(|(on, keys)| {
        let keys: Vec<String> = keys.iter().map(|key| key.name()).collect();
        json!({"on": on.name(), "keys": keys})
    });
    format!("DR({})", json!(row))
}

/// The agents installed (`installed`: agents.rs `known`), for the marks shown where no tab is
/// left. Read as data: what is not a list is none.
pub(super) fn starts(installed: &str) -> String {
    let agents = (serde_json::from_str::<serde_json::Value>(installed).ok())
        .filter(serde_json::Value::is_array)
        .unwrap_or_else(|| json!([]));
    format!("AG({agents})")
}

/// The Event Center as the strip shows it: `events` (a JSON list, newest first), and the list itself while it is `open`.
pub(super) fn center(events: &str, open: bool) -> String {
    let events = if events.is_empty() { "[]" } else { events };
    format!("V({events}, {open})")
}

/// The strip's page: dressed in the frame's stylesheet, clear over the window's glass.
pub(super) const PAGE: &str = include_str!("strip.html");

/// The SHA-384 of the page's one script, its resize helper, the dialog's script and the tree's in:
/// the page's policy runs it alone.
const SCRIPT_SHA384: &str = include_str!("strip.sha384");

/// The strip's page: the trusted UI's resize helper, the window's dialog (dialog.rs), the side's
/// tree of files (tree.rs) and a terminal's find row (its markup, words and keys shared with the
/// terminal's own page) inlined, so it opens without external resources, its bars as tall as the
/// window lays them out (`BAR`, `ROW`: its style, not its script), and the agents' `marks` (JSON) in it as data its script reads, never as script.
pub(super) fn page(marks: &str) -> String {
    // Inside a script element only `</script` ends it: no `<` of the data reaches the parser.
    PAGE.replacen("/*STRIP_REACT*/", include_str!("strip.bundle.js"), 1)
        .replacen("/*RESIZE_HANDLES*/", include_str!("resize.js"), 1)
        .replacen("/*ACROSS_JS*/", include_str!("../page/across.js"), 1)
        .replacen("/*REVEAL_JS*/", include_str!("../page/reveal.js"), 1)
        .replacen("/*DIALOG_CSS*/", include_str!("dialog.css"), 1)
        .replacen("/*TREE_JS*/", include_str!("tree.js"), 1)
        .replacen("/*TREE_ROWS_JS*/", include_str!("tree_rows.js"), 1)
        .replacen("/*TREE_KEYS_JS*/", include_str!("tree_keys.js"), 1)
        .replacen("/*TREE_CARRY_JS*/", include_str!("tree_carry.js"), 1)
        .replacen("/*TREE_CSS*/", include_str!("tree.css"), 1)
        .replacen("<!--FIND_ROW-->", crate::page::FIND_ROW, 1)
        .replacen("/*FIND_ROW_JS*/", include_str!("../page/find.js"), 1)
        .replacen("{{hash}}", SCRIPT_SHA384, 1)
        .replacen("{{bar}}", &BAR.to_string(), 1)
        .replacen("{{row}}", &ROW.to_string(), 1)
        .replacen(
            "id=\"marks\">{}<",
            &format!("id=\"marks\">{}<", marks.replace('<', "\\u003c")),
            1,
        )
        .replacen("id=\"kinds\">[]<", &made::kinds(), 1)
        .replacen("id=\"commands\">[]<", &made::commands(), 1)
}

#[cfg(test)]
#[path = "strip_tests.rs"]
mod tests;
