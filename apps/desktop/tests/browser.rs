//! The window's own scenes in a real window: its panels, terminals, board and states. The event
//! loop must own the main thread, so this test has its own `main` (`harness = false`).
#![expect(
    clippy::disallowed_methods,
    clippy::too_many_lines,
    reason = "test code: its own `main` exits with the run's code; a scenario is one window's \
              checks, read in order"
)]
// Clippy 1.100 reads a test with its own `main` as test code, where clippy.toml lets a test
// unwrap, panic and print; clippy before it does not. An `expect` of these holds under one and
// fails under the other, so they are allowed.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::print_stdout,
    clippy::print_stderr,
    reason = "test code: a panic fails the test; its own `main` prints the harness's lines"
)]

use std::panic::{AssertUnwindSafe, catch_unwind};

use localix_code::browser;

#[path = "support/board.rs"]
mod board;
#[path = "support/panel.rs"]
mod panel;
#[cfg(target_os = "macos")]
#[path = "support/pasteboard.rs"]
mod pasteboard;
#[cfg(target_os = "macos")]
#[path = "support/presence.rs"]
mod presence;
#[cfg(target_os = "macos")]
#[path = "support/resume.rs"]
mod resume;
#[path = "support/room.rs"]
mod room;
#[path = "support/serve.rs"]
#[expect(
    dead_code,
    reason = "the run starts a real localixd; the rest is the daemon tests'"
)]
mod serve;
#[cfg(target_os = "macos")]
#[path = "support/status.rs"]
mod status;
#[cfg(target_os = "macos")]
#[path = "support/term_access.rs"]
mod term_access;
#[cfg(target_os = "macos")]
#[path = "support/term_carry.rs"]
mod term_carry;
#[path = "support/term_close.rs"]
mod term_close;
#[cfg(target_os = "macos")]
#[path = "support/term_drag.rs"]
mod term_drag;
#[cfg(target_os = "macos")]
#[path = "support/term_drop.rs"]
mod term_drop;
#[path = "support/term_find.rs"]
mod term_find;
#[path = "support/term_look.rs"]
mod term_look;
#[cfg(target_os = "macos")]
#[path = "support/term_modes.rs"]
mod term_modes;
#[cfg(target_os = "macos")]
#[path = "support/term_raise.rs"]
mod term_raise;
#[path = "support/term_said.rs"]
mod term_said;
#[cfg(target_os = "macos")]
#[path = "support/term_select.rs"]
mod term_select;
#[cfg(target_os = "macos")]
#[path = "support/term_split.rs"]
mod term_split;
#[path = "support/terminal_view.rs"]
mod terminal_view;
#[cfg(target_os = "macos")]
#[path = "support/ui.rs"]
mod ui;
#[cfg(target_os = "macos")]
#[path = "support/zoom.rs"]
mod zoom;

fn main() {
    // Real windows: only when asked for (a display is needed, and the screen is shared).
    if std::env::var_os("LOCALIX_CODE_DISPLAY_TESTS").is_none() {
        return;
    }
    // The panel's and the glass's windows are shown ones: rendered, and never over what the
    // person is watching.
    // A test build's home is the one it is given (paths.rs): its own, for what a scene
    // writes.
    let home = std::env::temp_dir().join(format!("localix-code-display-{}", std::process::id()));
    std::fs::create_dir_all(&home).unwrap();
    // SAFETY: the first thing the process does, before any thread starts.
    unsafe { std::env::set_var("DESK_WINDOWS", "unseen") };
    // SAFETY: as above.
    unsafe { std::env::set_var("LOCALIX_CODE_TEST_DIR", &home) };
    // The settings a scene changes are the run's own, never the person's (paths.rs `config`).
    // SAFETY: as above.
    unsafe { std::env::set_var("XDG_CONFIG_HOME", home.join("config")) };
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|arg| arg == "--list") {
        if !args.iter().any(|arg| arg == "--ignored") {
            println!("panel: test");
        }
        return;
    }
    let filters: Vec<&String> = args.iter().filter(|arg| !arg.starts_with('-')).collect();
    let chosen =
        |name: &str| filters.is_empty() || filters.iter().any(|f| name.contains(f.as_str()));
    let paneling = chosen("panel");
    if !paneling {
        return;
    }
    // Every terminal of the run is one of a localixd of its own (`LOCALIXD_BIN`), its shell
    // zsh, in a folder short enough for its socket; the desk and the scenes find it by
    // `LOCALIXD_HOME`.
    let Some(localixd) = std::env::var_os("LOCALIXD_BIN") else {
        eprintln!("LOCALIXD_BIN: the localixd the run's terminals are of");
        std::process::exit(2);
    };
    let root = std::path::PathBuf::from(format!("/tmp/lcd-{}", std::process::id()));
    // Room for the scene that opens more terminals than localixd's default holds at once.
    std::fs::create_dir_all(root.join("lxd")).unwrap();
    std::fs::write(root.join("lxd/daemon.toml"), "[terminals]\nopen = 64\n").unwrap();
    let daemon = serve::Daemon::start(
        std::path::Path::new(&localixd),
        &root,
        "exec /bin/zsh \"$@\"",
    );
    // SAFETY: as above: the daemon was started as a process, no thread of this one.
    unsafe { std::env::set_var("LOCALIXD_HOME", root.join("lxd")) };
    // A word more after `panel` picks the scenes whose names hold it (`panel carried`): the
    // first panel's, which the others stand on, runs with them.
    let only: Vec<String> = (filters.iter())
        .filter(|word| !"panel".contains(word.as_str()))
        .map(|word| (*word).clone())
        .collect();
    let picked = move |name: &str| {
        only.is_empty() || name == "panel (first)" || only.iter().any(|word| name.contains(word))
    };
    // A window that cannot open ends the run with 3.
    browser::host(move |browser| {
        let run = |name: &str, test: &dyn Fn()| {
            if !picked(name) {
                return true;
            }
            match catch_unwind(AssertUnwindSafe(test)) {
                Ok(()) => {
                    println!("{name}: ok");
                    true
                }
                Err(_) => false,
            }
        };
        if paneling && !run("panel (first)", &|| panel::first(&browser)) {
            return 1;
        }
        // A terminal drawn by the window itself, and the keys its view hands the program.
        #[cfg(target_os = "macos")]
        if paneling && !run("terminal view", &|| terminal_view::scenario(&browser)) {
            return 1;
        }
        // A terminal closed leaves nothing of its view in the window.
        if paneling && !run("terminal closed", &|| term_close::scenario(&browser)) {
            return 1;
        }
        // Find in a terminal, through the toolbar's row alone under it.
        if paneling && !run("terminal find", &|| term_find::scenario(&browser)) {
            return 1;
        }
        // A terminal's colours, links, copy, bell and full screen.
        if paneling && !run("terminal said", &|| term_said::scenario(&browser)) {
            return 1;
        }
        // Selecting with the pointer, Copy, Select All, the scrollbar and the wheel.
        #[cfg(target_os = "macos")]
        if paneling && !run("terminal selection", &|| term_select::scenario(&browser)) {
            return 1;
        }
        // What a program asks of its terminal: focus reports, the cursor's shape, framed paste.
        #[cfg(target_os = "macos")]
        if paneling && !run("terminal modes", &|| term_modes::scenario(&browser)) {
            return 1;
        }
        // The display options and the settings drawn at once, the long line wrapped again.
        if paneling && !run("terminal look", &|| term_look::scenario(&browser)) {
            return 1;
        }
        // VoiceOver, an agent's picture, and a view out of sight.
        #[cfg(target_os = "macos")]
        if paneling && !run("terminal reader", &|| term_access::scenario(&browser)) {
            return 1;
        }
        // Two views in a split tab, zoomed and back: macOS's, where a pane takes its rectangle
        // (on Linux a terminal's view fills the window's box, linux/view.rs `place`).
        #[cfg(target_os = "macos")]
        if paneling && !run("terminal split", &|| term_split::scenario(&browser)) {
            return 1;
        }
        // A tab carried from the side across a terminal: the tab itself stands where it would
        // land, which changes only as the pointer crosses into another edge's zone.
        #[cfg(target_os = "macos")]
        if paneling && !run("terminal carried over", &|| term_drop::scenario(&browser)) {
            return 1;
        }
        // A tab carried under and over a terminal with a full screen: its text is raised with
        // the pane's edge, never at once.
        #[cfg(target_os = "macos")]
        if paneling
            && !run("terminal carried over, its text raised", &|| {
                term_raise::scenario(&browser)
            })
        {
            return 1;
        }
        // A carried tab put back with Escape, carried out of its window, and along its list.
        #[cfg(target_os = "macos")]
        if paneling
            && !run("tab carried back and out", &|| {
                term_carry::scenario(&browser)
            })
        {
            return 1;
        }
        // The split's divider dragged and its window resized: each terminal told its grid once
        // the size settles, its text in place meanwhile, nothing animated or left empty.
        #[cfg(target_os = "macos")]
        if paneling && !run("terminal split moved", &|| term_drag::scenario(&browser)) {
            return 1;
        }
        #[cfg(target_os = "macos")]
        if paneling && !run("UI motion and split", &|| ui::scenario(&browser)) {
            return 1;
        }
        #[cfg(target_os = "macos")]
        if paneling && !run("UI split of three", &|| ui::three(&browser)) {
            return 1;
        }
        #[cfg(target_os = "macos")]
        if paneling && !run("UI pane keys", &|| ui::keys(&browser)) {
            return 1;
        }
        #[cfg(target_os = "macos")]
        if paneling && !run("UI zoom", &|| zoom::scenario(&browser)) {
            return 1;
        }
        if paneling && !run("board (reopened)", &|| board::reopened(&browser)) {
            return 1;
        }
        // The Event Center lies over the pages: macOS's, where the strip does.
        #[cfg(target_os = "macos")]
        if paneling && !run("event center", &|| board::center(&browser)) {
            return 1;
        }
        // What a terminal's program says of its state shows in the side and the Event Center.
        #[cfg(target_os = "macos")]
        if paneling && !run("program status", &|| status::scenario(&browser)) {
            return 1;
        }
        // More terminals than the app once held open in one window, and none is ended for another.
        if paneling && !run("more terminals than sixteen", &|| room::scenario(&browser)) {
            return 1;
        }
        // A coding agent left running goes on in its terminal after the app opens again.
        #[cfg(target_os = "macos")]
        if paneling && !run("agent resumed", &|| resume::scenario(&browser)) {
            return 1;
        }
        // Putting the window away is macOS's: elsewhere the button minimizes as the system does.
        #[cfg(target_os = "macos")]
        if paneling
            && !run("presence", &|| {
                presence::never_active(|| presence::scenario(&browser));
            })
        {
            return 1;
        }
        let paneled = !paneling
            || run("panel", &|| {
                panel::scenario(&browser);
                panel::glass(&browser);
                board::scenario(&browser);
                // Last: the window in use is the new one after it.
                panel::windows(&browser);
            });
        // The run's localixd stops with it: the process ends as `host` returns.
        drop(daemon);
        if paneled { 0 } else { 1 }
    });
}
