//! Tests of each command's one declaration: the window it goes to, and whether the window is
//! kept on its project and drawn at once after it (it settles), drawn once the turn is over
//! (it tells), or neither.

use std::sync::Arc;
use std::sync::mpsc::sync_channel;

use super::super::super::panel::Body;
use super::super::super::presence::Event;
use super::super::super::strip::{Click, Key, Seek};
use super::super::super::term_view::TermProbe;
use super::super::super::windows::Route;
use super::super::Confirm;
use super::{Cmd, Drawn};

/// Every command but those that name a pane or a window, each once, with how it is drawn.
fn unnamed() -> Vec<(Cmd, Route, Drawn)> {
    let (dressed, _) = sync_channel(1);
    let (held, _) = sync_channel(1);
    let (listed, _) = sync_channel(1);
    let (acted, _) = sync_channel(1);
    let (presented, _) = sync_channel(1);
    let (asked, _) = sync_channel(1);
    let confirm = Confirm {
        title: String::new(),
        detail: String::new(),
        yes: String::new(),
        other: None,
    };
    vec![
        (
            Cmd::Panel((1, String::new(), Body::Page(String::new()), Arc::default())),
            Route::Current,
            Drawn::Settles,
        ),
        (Cmd::Clicked(String::new()), Route::Current, Drawn::Settles),
        (
            Cmd::SideClicked(String::new()),
            Route::Current,
            Drawn::Settles,
        ),
        (
            Cmd::NavClicked(String::new()),
            Route::Current,
            Drawn::Settles,
        ),
        (Cmd::Restyle, Route::All, Drawn::Itself),
        (Cmd::Strip, Route::All, Drawn::Told),
        (Cmd::Go(String::new()), Route::Current, Drawn::Settles),
        (Cmd::Light(Key(1)), Route::Current, Drawn::Itself),
        (Cmd::Arranged(vec![], vec![]), Route::All, Drawn::Settles),
        (Cmd::NewWindow(2), Route::Current, Drawn::Itself),
        (Cmd::Dressed(dressed), Route::Current, Drawn::Itself),
        (Cmd::Keys(held), Route::Current, Drawn::Itself),
        // A step of find in a terminal draws itself: it changes no tab.
        (Cmd::Seek(Seek::Close), Route::Current, Drawn::Itself),
        (Cmd::Listing(listed), Route::Current, Drawn::Itself),
        (Cmd::Act(Click::Side, acted), Route::Current, Drawn::Settles),
        (
            Cmd::Presence(Event::Collapse),
            Route::Current,
            Drawn::Itself,
        ),
        (Cmd::Opened, Route::Current, Drawn::Itself),
        // Text a page copies goes on the pasteboard: it changes no tab.
        (Cmd::Copy("bun test".into()), Route::Current, Drawn::Itself),
        (Cmd::Presented(presented), Route::Current, Drawn::Itself),
        (Cmd::Confirm(confirm, asked), Route::Current, Drawn::Itself),
        // A web address goes to the person's Chrome, a file to the app the system opens it
        // with: neither changes the window.
        (
            Cmd::Link("https://example.com/".into()),
            Route::Current,
            Drawn::Itself,
        ),
        (
            Cmd::Outside("/tmp/a.pdf".into()),
            Route::Current,
            Drawn::Itself,
        ),
        (Cmd::Exit(0), Route::Current, Drawn::Itself),
    ]
}

/// The commands that name a pane or a window, with the one they go to.
fn named() -> Vec<(Cmd, Route, Drawn)> {
    let pane = |key: &str| Route::Pane(key.to_string());
    let (acted, _) = sync_channel(1);
    let (shut, _) = sync_channel(1);
    let file = Key(crate::browser::FILE + 5);
    vec![
        (
            Cmd::Peek {
                panel: 3,
                script: String::new(),
                reply: sync_channel(1).0,
            },
            pane("t3"),
            Drawn::Itself,
        ),
        (Cmd::Paint(3), pane("t3"), Drawn::Itself),
        (
            Cmd::TermProbe(3, TermProbe::Seen, sync_channel(1).0),
            pane("t3"),
            Drawn::Itself,
        ),
        (
            Cmd::TermShot(3, sync_channel(1).0),
            pane("t3"),
            Drawn::Itself,
        ),
        (Cmd::Unpanel(3), pane("t3"), Drawn::Settles),
        (
            Cmd::PanelMenu(3, (1, 2), vec![], false),
            pane("t3"),
            Drawn::Itself,
        ),
        (Cmd::Titled(2, "zsh".into()), pane("t2"), Drawn::Told),
        (
            Cmd::Act(Click::Show(file), acted),
            pane("f5"),
            Drawn::Settles,
        ),
        (
            Cmd::Act(Click::Close(Key(9)), shut),
            pane("t9"),
            Drawn::Settles,
        ),
        (
            Cmd::Pressed(77, 1.0, 2.0),
            Route::Pressed(77),
            Drawn::Itself,
        ),
    ]
}

#[test]
fn each_command_declares_the_window_it_goes_to_and_how_it_is_drawn() {
    for (at, (command, route, drawn)) in unnamed().into_iter().chain(named()).enumerate() {
        assert_eq!(
            (command.route(), command.drawn()),
            (route, drawn),
            "command {at}"
        );
    }
}
