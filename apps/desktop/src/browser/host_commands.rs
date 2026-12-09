//! Commands sent to the native event loop; no window or shared state lives here.

use std::sync::mpsc::SyncSender;

use crate::WindowTab;
use crate::kind::{Given, Question};

use super::super::strip::{Click, Key, Seek};
use super::super::windows::Route;
use super::{Arranged, Confirm, Dressing, Shot, panel};

pub(in super::super) enum Cmd {
    /// For checks: a script run in a panel's page (or a part of the strip's, `host::STRIP`…),
    /// answered with its value.
    Peek {
        panel: u32,
        script: String,
        reply: SyncSender<Result<serde_json::Value, String>>,
    },
    /// Open a panel as a tab: its id, title and page, and what it shares with its caller.
    Panel(panel::Opening),
    /// Run a panel's newest frame.
    Paint(u32),
    /// Close a panel.
    Unpanel(u32),
    /// For checks: what a terminal's view is told or shows (term_view.rs).
    TermProbe(
        u32,
        super::super::term_view::TermProbe,
        SyncSender<Option<super::super::term_view::TermAnswer>>,
    ),
    /// A picture of a terminal as its view draws it, drawn by the window (term_view.rs).
    TermShot(u32, SyncSender<Result<Shot, String>>),
    /// A panel's menu, where the person right-clicked in it (`m` of its page).
    PanelMenu(u32, (u32, u32), Vec<super::super::choice::Entry>, bool),
    /// A web address the person followed (Command-clicked in a terminal, opened from a panel's
    /// text, a link in a chat's answer): opened in their Chrome (`platform::open_web`).
    Link(String),
    /// A file the person picked that no tab takes: opened in the app the system opens it with.
    Outside(std::path::PathBuf),
    /// A command the person typed in a panel's terminal ended, after so long, with its code if
    /// the shell said one: news for them if they were not looking (`panel::unattended`).
    CommandEnded(u32, Option<i32>, std::time::Duration),
    /// A panel's page took a title.
    Titled(u32, String),
    /// What the person clicked on the strip.
    Clicked(String),
    /// What the person clicked in the side: as the strip says it, its points the side's.
    SideClicked(String),
    /// The person clicked in the view under the strip (the start of a new tab, a find row):
    /// said as the strip says it, its points the view's.
    NavClicked(String),
    /// The person clicked in the documents' row: said as the strip says it, its points the row's.
    DocsClicked(bool, String),
    /// The person clicked in the status bar: said as the strip says it, its points the bar's.
    StatusClicked(String),
    /// A step of a terminal's find row (deck_find.rs).
    Seek(Seek),
    /// The person's settings changed: the window takes them.
    Restyle,
    /// The app's welcome was finished, skipped or put away (welcome.rs): seen, and let go.
    Welcomed,
    /// localixd told the settings it keeps (`settings_daemon.rs`): a welcome waiting for them
    /// is weighed.
    DaemonTold,
    /// Tell the strip what the window holds (a tab's title changed).
    Strip,
    /// The window goes to the project of this key (one the app just made, the person's pick).
    Go(String),
    /// The person was taken to this tab from elsewhere (a notice, the search, a chat): it is lit
    /// a moment where the window lists it, as any place gone to is (`page/reveal.ts`).
    Light(Key),
    /// The layout of the windows' projects (`Browser::arranged`), and the windows open, the main
    /// one first: drawn as it is.
    Arranged(Vec<i64>, Vec<Arranged>),
    /// News of a project's tree of files (its key): the call that draws it in a side that
    /// shows that tree.
    Tree(String, String),
    /// A project's Git state (its key, whose it is, the state as the side's Git view takes
    /// it), drawn in the sides or the status bars that show that project.
    Git(String, GitFor, serde_json::Value),
    /// The app opened window `i64` (`Browser::new_window`): the window in use from now on, its
    /// deck made with the first tab it is given.
    NewWindow(i64),
    /// For checks: how the window is dressed, once tinted again.
    Dressed(SyncSender<Option<Dressing>>),
    /// For checks: which of the window's views holds its keys (`nav`, `strip`, `side`, or a
    /// tab's key).
    Keys(SyncSender<Option<String>>),
    /// The window's tabs; `None` while it is closed.
    Listing(SyncSender<Option<Vec<WindowTab>>>),
    /// Show or close a tab by its key, for the agent: the task goes on whatever closes.
    Act(Click, SyncSender<Result<(), String>>),
    /// What the agent or the person did to the window's presence (presence.rs).
    #[cfg_attr(
        all(not(target_os = "macos"), not(test)),
        expect(
            dead_code,
            reason = "only macOS conceals the window and tells of its presence"
        )
    )]
    Presence(super::super::presence::Event),
    /// The person pressed in one of the app's windows (an NSWindow's address), at `x`, `y`
    /// points from its top left (presses.rs).
    #[cfg_attr(
        all(not(target_os = "macos"), not(test)),
        expect(dead_code, reason = "only macOS tells of presses in its windows")
    )]
    Pressed(usize, f64, f64),
    /// The person opened the app (its Dock icon): the window back, and the app
    /// they use from then on.
    Opened,
    /// Text a page copied, for the system's pasteboard (written on the window's thread, where the
    /// pasteboard is reached).
    Copy(String),
    /// For checks: the window's state, `hidden`, `away` or `expanded`.
    Presented(SyncSender<&'static str>),
    /// Ask the person; the reply is whether they went on.
    Confirm(Confirm, SyncSender<bool>),
    /// A tab's question (`kind::Tab::ask`); the reply is what the person gave when they went
    /// on, none when they did not.
    Ask(Question, SyncSender<Option<Given>>),
    Exit(i32),
}

/// How the window is drawn after a command.
#[derive(Debug, PartialEq, Eq)]
pub(in super::super) enum Drawn {
    /// It tells of a change (a title, a page loaded, the past kept): drawn once per turn of the
    /// loop, however many came in it.
    Told,
    /// The person or an agent did it, and it may change the tab shown or a tab's project: the
    /// window is kept on the project shown and drawn at once, so the next call sees it. What is
    /// drawn on the way is held until then.
    Settles,
    /// It draws what it changes itself, if anything.
    Itself,
}

/// Each command's one declaration beside the enum: every new command is placed here, the
/// compiler asks for it.
impl Cmd {
    /// Which window it is for: what names a pane goes to the window it is in, a press to its
    /// window; what changes for all is drawn in every one.
    pub(in super::super) fn route(&self) -> Route {
        let term = |id: u32| Route::Pane(Key(id).name());
        match self {
            Cmd::Peek { panel: id, .. }
            | Cmd::Paint(id)
            | Cmd::TermProbe(id, ..)
            | Cmd::TermShot(id, _)
            | Cmd::Unpanel(id)
            | Cmd::PanelMenu(id, ..)
            | Cmd::CommandEnded(id, ..)
            | Cmd::Titled(id, _) => term(*id),
            Cmd::Act(Click::Show(key) | Click::Close(key), _) => Route::Pane(key.name()),
            Cmd::Pressed(window, ..) => Route::Pressed(*window),
            Cmd::Strip | Cmd::Arranged(..) | Cmd::Tree(..) | Cmd::Git(..) | Cmd::Restyle => {
                Route::All
            }
            Cmd::Act(..)
            | Cmd::Panel(_)
            | Cmd::Clicked(_)
            | Cmd::SideClicked(_)
            | Cmd::NavClicked(_)
            | Cmd::DocsClicked(..)
            | Cmd::StatusClicked(_)
            | Cmd::Seek(_)
            | Cmd::Go(_)
            | Cmd::Light(_)
            | Cmd::Dressed(_)
            | Cmd::Keys(_)
            | Cmd::Listing(_)
            | Cmd::Presence(_)
            | Cmd::NewWindow(_)
            | Cmd::Opened
            | Cmd::Copy(_)
            | Cmd::Presented(_)
            | Cmd::Confirm(..)
            | Cmd::Ask(..)
            | Cmd::Link(..)
            | Cmd::Outside(_)
            | Cmd::Welcomed
            | Cmd::DaemonTold
            | Cmd::Exit(_) => Route::Current,
        }
    }

    /// How the window is drawn after it.
    pub(in super::super) fn drawn(&self) -> Drawn {
        match self {
            Cmd::Strip | Cmd::Titled(..) => Drawn::Told,
            Cmd::Go(_)
            | Cmd::Arranged(..)
            | Cmd::Panel(_)
            | Cmd::Unpanel(_)
            | Cmd::Act(..)
            | Cmd::Clicked(_)
            | Cmd::SideClicked(_)
            | Cmd::NavClicked(_)
            | Cmd::DocsClicked(..)
            | Cmd::StatusClicked(_)
            | Cmd::Welcomed => Drawn::Settles,
            Cmd::Peek { .. }
            | Cmd::Paint(_)
            | Cmd::TermProbe(..)
            | Cmd::TermShot(..)
            | Cmd::PanelMenu(..)
            | Cmd::CommandEnded(..)
            | Cmd::Restyle
            | Cmd::Tree(..)
            | Cmd::Git(..)
            | Cmd::Light(_)
            | Cmd::Seek(_)
            | Cmd::NewWindow(_)
            | Cmd::Dressed(_)
            | Cmd::Keys(_)
            | Cmd::Listing(_)
            | Cmd::Presence(_)
            | Cmd::Pressed(..)
            | Cmd::Opened
            | Cmd::Copy(_)
            | Cmd::Presented(_)
            | Cmd::Confirm(..)
            | Cmd::Ask(..)
            | Cmd::Link(..)
            | Cmd::Outside(_)
            | Cmd::DaemonTold
            | Cmd::Exit(_) => Drawn::Itself,
        }
    }
}

#[cfg(test)]
#[path = "host_commands_tests.rs"]
mod tests;

/// Who a project's Git state is for: the side's Git view (the repository it shows, the
/// project's or one inside it) or the status bar (the project's own).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum GitFor {
    Side,
    Status,
}
