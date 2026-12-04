//! The program's start: Localix Code opened as an app (the Finder, the Dock, `open`), or
//! `serve`, the app's own launch out of sight (LaunchServices, the end-to-end runs, the test
//! server). The app has no command line of its own: agents reach it from the app's chats.
//! Exit codes: 0 done, 1 the app failed, 3 the arguments are wrong.

mod app;
mod former;

use std::process::ExitCode;

use crate::out::{say, warn};

const OK: u8 = 0;
const FAILED: u8 = 1;
const UNREACHABLE: u8 = 3;

const HELP: &str =
    "llxcode: the program of Localix Code, the native workspace for many coding agents at once

Usage:
  llxcode open [DIR]     the app: the window to you (the app's icon does the same); with DIR, a
                         folder, on it as a project
  llxcode --version

Environment: LLXCODE_HOME (where its log and screenshots go).";

pub fn run(args: Vec<String>) -> ExitCode {
    let opened = crate::bundle::opened(&args);
    // What LLX Desk 0.1.6 left, put right before anything reads the app's files.
    if let Some(code) = former::begin(&args, opened) {
        return ExitCode::from(code);
    }
    // Opened as Localix Code.app: the app itself.
    if opened {
        return ExitCode::from(app::run());
    }
    let mut args = args.into_iter();
    let command = args.next();
    let rest: Vec<String> = args.collect();
    let code = match command.as_deref() {
        None | Some("help" | "-h" | "--help") => {
            say(HELP);
            OK
        }
        Some("-V" | "--version") => {
            say(concat!("llxcode ", env!("CARGO_PKG_VERSION")));
            OK
        }
        Some("serve") => return serve(&rest),
        Some("open") => match rest.as_slice() {
            [] => app::open(),
            [dir] if std::path::Path::new(dir).is_dir() => app::open_in(dir),
            _ => usage("open takes one folder at most"),
        },
        Some(other) => usage(&format!("no command `{other}`\n\n{HELP}")),
    };
    ExitCode::from(code)
}

fn usage(why: &str) -> u8 {
    warn(&format!("llxcode: {why}"));
    UNREACHABLE
}

/// `serve`: the app's launch out of sight, as a call starts it (LaunchServices, or a plain
/// process where there is no bundle).
fn serve(args: &[String]) -> ExitCode {
    let flags: Vec<&str> = args.iter().map(String::as_str).collect();
    if let Some(bad) = flags
        .iter()
        .find(|f| !["--headless", "--no-window"].contains(f))
    {
        return ExitCode::from(usage(&format!(
            "serve takes --headless and --no-window, not `{bad}`"
        )));
    }
    crate::server::log_to_home();
    let bound = match crate::server::bind() {
        Ok(crate::server::Binding::Bound(bound)) => bound,
        // Another server of this user holds the lock, whatever its build: there is one, and the
        // clients reach it. Nothing to say.
        Ok(crate::server::Binding::Running) => return ExitCode::SUCCESS,
        Err(why) => return ExitCode::from(usage(&format!("cannot serve: {why}"))),
    };
    let serve = Serving {
        headless: flags.contains(&"--headless"),
        windowless: flags.contains(&"--no-window"),
        opened: false,
    };
    ExitCode::from(serving(bound, serve))
}

/// How the server runs.
#[derive(Clone, Copy)]
pub(super) struct Serving {
    /// Its pages drawn out of sight.
    pub headless: bool,
    /// No window at all: terminals only.
    pub windowless: bool,
    /// The person opened the app: the window comes to them at once.
    pub opened: bool,
}

/// A kind of tab that draws itself, as the app lists it: what it says of itself, read without
/// opening it, and how the app opens it from the data folder.
struct Listed {
    about: &'static crate::kind::About,
    open: fn(&std::path::Path) -> Result<std::sync::Arc<dyn crate::kind::Kind>, String>,
}

/// The kinds of tab that draw themselves, listed once: the app opens them before the window and
/// the desk are made, which both read the list and name no kind; the guide reads what each says.
static KINDS: [Listed; 3] = [
    Listed {
        about: &crate::git_diff::ABOUT,
        open: |_| {
            Ok(std::sync::Arc::new(crate::git_diff::Diff::new(
                crate::browser::file_picture,
                crate::browser::file_drawing,
            )))
        },
    },
    Listed {
        about: &crate::acp::ABOUT,
        open: |_| {
            Ok(crate::acp::Agents::open(
                crate::browser::fresh_commands_path,
            ))
        },
    },
    Listed {
        about: &crate::catalog::kind::ABOUT,
        open: |data| Ok(crate::catalog::kind::Store::open(data)?),
    },
];

fn list_kinds() {
    let data = crate::paths::data();
    let kinds = (KINDS.iter())
        .filter_map(|listed| {
            (listed.open)(&data)
                .inspect_err(|why| {
                    log::warn!("there is no {} in this run: {why}", listed.about.title)
                })
                .ok()
        })
        .collect();
    crate::kind::install(kinds);
}

/// Serve on `bound` until the server stops; its exit code. With a display the window's event
/// loop owns this thread and the server runs beside it; the process ends with the code it
/// returns.
pub(super) fn serving(bound: crate::server::Bound, serve: Serving) -> u8 {
    // A test build never opens a window; `LLXCODE_NO_WINDOW` asks for the same in any.
    let windowless = serve.windowless
        || cfg!(feature = "test-server")
        || std::env::var_os("LLXCODE_NO_WINDOW").is_some_and(|v| !v.is_empty());
    list_kinds();
    let begin = crate::server::Begin {
        headless: serve.headless,
        opened: serve.opened,
    };
    if windowless || !crate::browser::has_display() {
        return u8::try_from(crate::server::run(&bound, None, begin)).unwrap_or(FAILED);
    }
    let code =
        crate::browser::host(move |browser| crate::server::run(&bound, Some(browser), begin));
    u8::try_from(code).unwrap_or(FAILED)
}
