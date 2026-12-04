//! The program's start. Localix Code has no command line: the program takes no argument, and
//! however it is started (the Finder, the Dock, Spotlight, a login item, or run where there is
//! no bundle) it is the app. Nothing else starts it; every other party (its chats' agents, the
//! tests, a script) only connects to the app that runs. Exit codes: 0 done, 1 the app failed.

mod app;

use std::process::ExitCode;

const FAILED: u8 = 1;

pub fn run() -> ExitCode {
    ExitCode::from(app::run())
}

/// A kind of tab that draws itself, as the app lists it: what it says of itself, read without
/// opening it, and how the app opens it from the data folder.
struct Listed {
    about: &'static crate::kind::About,
    open: fn(&std::path::Path) -> Result<std::sync::Arc<dyn crate::kind::Kind>, String>,
}

/// The kinds of tab that draw themselves, listed once: the app opens them before the window and
/// the desk are made, which both read the list and name no kind; the guide reads what each says.
static KINDS: [Listed; 4] = [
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
    Listed {
        about: &crate::compare::ABOUT,
        open: |_| {
            Ok(std::sync::Arc::new(crate::compare::Compare::new(
                crate::browser::file_picture,
                crate::browser::file_drawing,
            )))
        },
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
fn serving(bound: crate::server::Bound) -> u8 {
    // A test build never opens a window; `LOCALIX_CODE_NO_WINDOW` asks for the same in any.
    let windowless = cfg!(feature = "test-server")
        || std::env::var_os("LOCALIX_CODE_NO_WINDOW").is_some_and(|v| !v.is_empty());
    list_kinds();
    if windowless || !crate::browser::has_display() {
        return u8::try_from(crate::server::run(&bound, None)).unwrap_or(FAILED);
    }
    let code = crate::browser::host(move |browser| crate::server::run(&bound, Some(browser)));
    u8::try_from(code).unwrap_or(FAILED)
}
