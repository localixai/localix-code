//! Strict readers of trusted UI messages: clicks, shortcuts, dragging and coordinates.

use super::{Key, SIDE};
use crate::browser::agents::AGENTS;

#[path = "keyed.rs"]
mod keyed;
#[path = "seek.rs"]
mod seek;
pub(in super::super) use keyed::{Finding, Keyed};
pub(in super::super) use seek::{Seek, Seeking};

/// A toolbar button the strip had no room for: it waits in the "»" menu.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in super::super) enum Tool {
    Chat,
    Board,
    Events,
    History,
}

impl Tool {
    /// The buttons, in the toolbar's order (and the menu's).
    pub(in super::super) const ALL: [Self; 4] =
        [Self::Chat, Self::Board, Self::Events, Self::History];

    /// The button the strip names by its id.
    fn parse(id: &str) -> Option<Self> {
        Some(match id {
            "ch" => Self::Chat,
            "bd" => Self::Board,
            "ev" => Self::Events,
            "hs" => Self::History,
            _ => return None,
        })
    }

    /// Its line in the "»" menu.
    pub(in super::super) fn label(self) -> &'static str {
        match self {
            Self::Chat => "Open Chat",
            Self::Board => "Open Board",
            Self::Events => "Event Center",
            Self::History => "History",
        }
    }

    /// Its bit in `Click::More`'s set.
    pub(in super::super) fn bit(self) -> u8 {
        match self {
            Self::Chat => 4,
            Self::Board => 8,
            Self::History => 1,
            Self::Events => 2,
        }
    }
}

/// Where the window's glass goes under a surface the strip lifts over the pages: its rectangle
/// of the strip (x, y, width, height), its corners' radius, and whether only its bottom corners
/// are round (the search's list hangs under its field).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in super::super) struct Under {
    pub(in super::super) rect: (u32, u32, u32, u32),
    pub(in super::super) radius: u32,
    pub(in super::super) bottom: bool,
}

/// `x y w h r`, and `bottom` where only the bottom corners are round: where the glass goes.
fn under(said: &str) -> Option<Under> {
    let mut parts = said.split(' ');
    let mut next = || parts.next()?.parse().ok();
    let rect = (next()?, next()?, next()?, next()?);
    let radius = next()?;
    let bottom = match parts.next() {
        None => false,
        Some("bottom") => true,
        Some(_) => return None,
    };
    parts.next().is_none().then_some(Under {
        rect,
        radius,
        bottom,
    })
}

/// What the person did on the strip.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in super::super) enum Click {
    Show(Key),
    Close(Key),
    Back,
    Forward,
    /// The history menu opens or closes.
    History,
    /// The history menu's entry of this number.
    Visit(i64),
    /// The offer bar's button that does it (`true`), or the other.
    Offer(bool),
    /// The Event Center opens or closes.
    Events,
    /// The Event Center opens, or stays open (a notice of the system's was clicked).
    Listed,
    /// The open menu closes (a click beside it).
    Unmenu,
    /// Action `.1` of the Event Center's event numbered `.0`.
    Event(u64, u8),
    /// The Event Center cleared: all it shows dismissed.
    Clear,
    /// Commenting on the pages turns on or off.
    Comment,
    /// The comments held go to whoever listens, and their marks leave the pages.
    Send,
    /// The strip's empty part is the titlebar: a press moves the window, a double click zooms it.
    Drag,
    Zoom,
    /// The window is put away (its yellow button, ⌘M).
    Collapse,
    /// The app quits (asked first while programs run).
    Quit,
    /// The page shown loads again.
    Reload,
    /// The page shown opens in the person's default browser.
    Outside,
    /// The side, the tabs' column, slides shut or open.
    Side,
    /// The side's Git view brought in front, the side opened first when it is shut (a chat's
    /// Changes or commit chip followed).
    SideGit,
    /// The person drags the side's edge: its width now, in points, and whether they let go.
    SideWidth(u32, bool),
    /// The person drags a divider of the split tab shown (its place among the tree's
    /// dividers): by how many points since they took hold of it, and whether they let go.
    SplitMove(usize, i32, bool),
    /// A divider double-clicked, or Home on it: its branch even again.
    SplitEven(usize),
    /// The person dragged a tab along the list: it goes before the other (none: to the end).
    Move(Key, Option<Key>),
    /// The person carried a document along its row: it goes before the other (none: last).
    Place(Key, Option<Key>),
    /// The centre row's "+": add a page or terminal to the current work session.
    NewTab(u32, u32),
    /// The size button at these points of the strip: the page's size, as the person picks.
    Frame(u32, u32),
    /// The project switcher at these points of the strip: a project, as the person picks.
    Projects(u32, u32),
    /// The shown tab's crumb at these points of the strip: the project's tabs, to show another.
    Tabs(u32, u32),
    /// "»" at these points of the strip, with the buttons it holds (`Tool::bit`s): one of them,
    /// as the person picks.
    More(u32, u32, u8),
    /// What the strip lifts over the pages (a dialog's card, the search's list, a menu, the
    /// address field's suggestions) is here, or nothing is: the window's glass goes under it.
    Glass(Option<Under>),
    /// A tab's menu (a right click on it), at these points of the strip.
    Menu(Key, u32, u32),
    /// The address field opens (its suggestions need the window) or shuts.
    Typing(bool),
    /// A shortcut's doing that no button of the strip does (shortcuts.rs).
    Key(Keyed),
    /// A coding agent's mark where no tab is left: a terminal that runs it (its id, agents.rs).
    Agent(&'static str),
    /// The search opens over the window (its list needs the window, as the open menus do).
    Search,
    /// The project at this place of the strip's `places` (the search's pick) is shown.
    Project(usize),
}

/// A drag's message after its name: how far (its first word), and whether the person let go
/// (`done` after it).
fn dragged(rest: &str) -> Option<(&str, bool)> {
    match rest.split_once(' ') {
        Some((far, "done")) => Some((far, true)),
        Some(_) => None,
        None => Some((rest, false)),
    }
}

/// The side: slid shut or open, or its Git view brought in front (`side git`).
fn side(rest: Option<&str>) -> Option<Click> {
    match rest {
        None => Some(Click::Side),
        Some("git") => Some(Click::SideGit),
        Some(_) => None,
    }
}

/// A menu asked for at a point of the strip, `x y`.
fn pointed(at: &str, make: fn(u32, u32) -> Click) -> Option<Click> {
    let (x, y) = at.split_once(' ')?;
    Some(make(x.parse().ok()?, y.parse().ok()?))
}

/// The click on the mark of the agent `id`: only one the app knows.
fn agent(id: &str) -> Option<Click> {
    let known = AGENTS.iter().find(|agent| agent.id == id)?;
    Some(Click::Agent(known.id))
}

/// A message from the strip's page: `show w3`, `close t1`, `back`, `forward`, `history`,
/// `visit 2`, `comment`, `send`, `drag`, `zoom`, `collapse`. Anything else is nothing.
pub(in super::super) fn click(body: &str) -> Option<Click> {
    let (verb, rest) = match body.split_once(' ') {
        Some((verb, rest)) => (verb, Some(rest)),
        None => (body, None),
    };
    match (verb, rest) {
        ("back", None) => Some(Click::Back),
        ("forward", None) => Some(Click::Forward),
        ("history", None) => Some(Click::History),
        ("events", None) => Some(Click::Events),
        ("events", Some("open")) => Some(Click::Listed),
        ("unmenu", None) => Some(Click::Unmenu),
        ("search", None) => Some(Click::Search),
        ("project", Some(at)) if at.bytes().all(|b| b.is_ascii_digit()) => {
            at.parse().ok().map(Click::Project)
        }
        ("clear", None) => Some(Click::Clear),
        ("event", Some(at)) => {
            let (event, action) = at.split_once(' ')?;
            Some(Click::Event(event.parse().ok()?, action.parse().ok()?))
        }
        ("comment", None) => Some(Click::Comment),
        ("send", None) => Some(Click::Send),
        ("drag", None) => Some(Click::Drag),
        ("zoom", None) => Some(Click::Zoom),
        ("collapse", None) => Some(Click::Collapse),
        ("quit", None) => Some(Click::Quit),
        ("reload", None) => Some(Click::Reload),
        ("outside", None) => Some(Click::Outside),
        ("side", rest) => side(rest),
        ("split-even", Some(at)) => at.parse().ok().map(Click::SplitEven),
        ("split-move", Some(rest)) => {
            let (at, rest) = rest.split_once(' ')?;
            let (by, done) = dragged(rest)?;
            Some(Click::SplitMove(at.parse().ok()?, by.parse().ok()?, done))
        }
        ("key", Some(words)) => Keyed::parse(words).map(Click::Key),
        ("agent", Some(id)) => agent(id),
        ("side-width", Some(rest)) => {
            let (width, done) = dragged(rest)?;
            // `usual`: the width the side has until the person drags it.
            #[expect(
                clippy::cast_possible_truncation,
                clippy::cast_sign_loss,
                reason = "SIDE is a few hundred whole points"
            )]
            let usual = SIDE as u32;
            match width {
                "usual" => Some(Click::SideWidth(usual, done)),
                width => width
                    .parse()
                    .ok()
                    .map(|width| Click::SideWidth(width, done)),
            }
        }
        ("new", Some(at)) => pointed(at, Click::NewTab),
        ("frame", Some(at)) => pointed(at, Click::Frame),
        ("tabs", Some(at)) => pointed(at, Click::Tabs),
        ("projects", Some(at)) => pointed(at, Click::Projects),
        ("more", Some(rest)) => {
            let mut parts = rest.split(' ');
            let x = parts.next()?.parse().ok()?;
            let y = parts.next()?.parse().ok()?;
            let mut held = 0;
            for id in parts {
                held |= Tool::parse(id)?.bit();
            }
            (held != 0).then_some(Click::More(x, y, held))
        }
        ("typing", Some("on")) => Some(Click::Typing(true)),
        ("typing", Some("off")) => Some(Click::Typing(false)),
        ("offer", Some("take")) => Some(Click::Offer(true)),
        ("offer", Some("later")) => Some(Click::Offer(false)),
        ("visit", Some(at)) if at.bytes().all(|b| b.is_ascii_digit()) => {
            at.parse().ok().map(Click::Visit)
        }
        ("glass", Some("none")) => Some(Click::Glass(None)),
        ("glass", Some(rest)) => under(rest).map(|under| Click::Glass(Some(under))),
        ("menu", Some(rest)) => {
            let mut parts = rest.split(' ');
            let key = Key::parse(parts.next()?)?;
            let x = parts.next()?.parse().ok()?;
            let y = parts.next()?.parse().ok()?;
            parts.next().is_none().then_some(Click::Menu(key, x, y))
        }
        ("show", Some(key)) => Key::parse(key).map(Click::Show),
        ("close", Some(key)) => Key::parse(key).map(Click::Close),
        (verb, rest) => dragged_tab(verb, rest),
    }
}

/// The work session the person named in the side (`name KEY WORDS`): the key its row stands
/// for, and its name as typed, one line, its spaces trimmed, at most 60 characters; no words, it
/// is called by its number again.
pub(in super::super) fn naming(said: &str) -> Option<(Key, String)> {
    let rest = said.strip_prefix("name ")?;
    let (key, words) = rest.split_once(' ').unwrap_or((rest, ""));
    let line = words.split_whitespace().collect::<Vec<_>>().join(" ");
    Some((Key::parse(key)?, line.chars().take(60).collect()))
}

/// A tab the person drags: along the list (`move KEY BEFORE|end`), a document along its row
/// (`place KEY BEFORE|end`). Over the pages it is the carry's (`carry.rs`).
fn dragged_tab(verb: &str, rest: Option<&str>) -> Option<Click> {
    match (verb, rest) {
        ("move" | "place", Some(rest)) => {
            let (key, before) = rest.split_once(' ')?;
            let before = match before {
                "end" => None,
                before => Some(Key::parse(before)?),
            };
            let to = if verb == "move" {
                Click::Move
            } else {
                Click::Place
            };
            Some(to(Key::parse(key)?, before))
        }
        _ => None,
    }
}

/// What the person clicked in another part of the window (the side, the browser's toolbar), said
/// as the strip says it: its points moved by `(x, y)`, where that part lies in the window.
pub(in super::super) fn moved(body: &str, (x, y): (f64, f64)) -> String {
    let parts: Vec<&str> = body.split(' ').collect();
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "a point of the window, whole and positive"
    )]
    let at = |value: &str, by: f64| -> Option<String> {
        let value: f64 = value.parse().ok()?;
        Some(((value + by).max(0.0).round() as u32).to_string())
    };
    let point = |px: &str, py: &str| Some(format!("{} {}", at(px, x)?, at(py, y)?));
    let moved = match parts.as_slice() {
        ["menu", key, px, py] => point(px, py).map(|p| format!("menu {key} {p}")),
        [
            verb @ ("new" | "frame" | "projects" | "tabs"),
            px,
            py,
            rest @ ..,
        ] => point(px, py).map(|p| [&[*verb, p.as_str()][..], rest].concat().join(" ")),
        ["more", px, py, rest @ ..] => {
            point(px, py).map(|p| [&["more", p.as_str()][..], rest].concat().join(" "))
        }
        ["glass", px, py, rest @ ..] if rest.len() >= 3 => {
            point(px, py).map(|p| [&["glass", p.as_str()][..], rest].concat().join(" "))
        }
        _ => None,
    };
    moved.unwrap_or_else(|| body.to_string())
}
