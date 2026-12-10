//! The module map as a table: what each top-level module may use of the others, written from
//! ARCHITECTURE.md, and the real dependencies it does not draw, each named with its reason.

/// What each top-level module may use of the others, from ARCHITECTURE.md's layer map: the
/// foundations and the kept owners depend on nothing above them, the window knows no domain
/// (P10), and the adapters reach the app through the client. A new module gets a row here.
pub(crate) const ALLOWED: &[(&str, &[&str])] = &[
    // Foundations: nothing of the crate.
    // The person's own setup for their coding agents: their login shell's PATH and variables,
    // their programs run within a deadline, and their agents' configuration files.
    // The person's account as the system keeps it: their login shell.
    ("account", &[]),
    ("agents", &["account", "fds"]),
    // The chat: a kind of tab that speaks the Agent Client Protocol to localixd, which the
    // updater finds, installs and keeps up to date.
    ("acp", &["kind", "page", "update"]),
    ("bundle", &[]),
    ("fds", &[]),
    ("fetch", &[]),
    ("kind", &[]),
    ("out", &[]),
    ("page", &[]),
    ("paths", &[]),
    ("served", &[]),
    ("shots", &[]),
    // The short commands' one table: the command line builds steps with it, the desk reads a
    // step given as a string with it.
    ("short", &[]),
    ("store", &[]),
    // What a terminal shows and is told, as data: the window draws it, the terminal is it.
    ("surface", &[]),
    ("view", &[]),
    ("wire", &[]),
    // What is kept, and the parts of their own: each below the desk, none knows the window.
    ("projects", &["store"]),
    ("ledger", &["projects", "store"]),
    ("layout", &["ledger", "projects", "store"]),
    ("board", &["page", "projects", "store"]),
    ("files", &["projects", "store"]),
    ("feed", &["layout", "projects", "store"]),
    // What the app's terminals are told for the agents run in them: where the program is, and
    // the app's own data folder for what it names, and a system tool run within a deadline.
    ("terminal", &["account", "fds", "surface"]),
    // An editor's page and what it is told: it knows no file but the text it is handed.
    ("editor", &["page"]),
    // A project's Git: read, changed and watched; it knows no window and no desk.
    ("git", &["agents", "files"]),
    ("git_diff", &["git", "kind", "page"]),
    // A turn's changes the chat made patches of, drawn on the diff page: no Git action on them.
    ("compare", &["git", "git_diff", "kind"]),
    // The app kept up to date: it knows where the app is, and nothing of the window or the desk.
    ("update", &["bundle", "fetch", "paths"]),
    // The Store's catalogue: what is published, kept and searched, and put into the agents
    // through the places `agents` knows. It knows no window and no desk.
    (
        "catalog",
        &["agents", "fetch", "kind", "page", "paths", "store"],
    ),
    // The answers are kept in the store and given to the window through `browser::Answers`.
    ("offers", &["browser", "store"]),
    // The window: its agents are looked for on the login shell's PATH, its Updates are the
    // updater's; it draws what it is sent.
    (
        "browser",
        &[
            "agents", "bundle", "kind", "page", "paths", "shots", "surface", "update", "view",
        ],
    ),
    // The window tool, over the window, the terminals and the kept owners.
    (
        "desk",
        &[
            "board", "browser", "editor", "feed", "files", "git", "git_diff", "kind", "layout",
            "ledger", "offers", "projects", "served", "short", "shots", "store", "surface",
            "terminal", "update", "view",
        ],
    ),
    // The socket: every method onto the desk, holding the window's handle; it tells the desk
    // what the terminals are told for the agents.
    (
        "server",
        &[
            "agent", "browser", "desk", "fds", "kind", "paths", "projects", "shots", "store",
            "wire",
        ],
    ),
    // The adapters. `start/app.rs` is the program opened as the app: the server with its window.
    ("client", &["bundle", "paths", "projects", "wire"]),
    (
        "start",
        &[
            "acp", "browser", "catalog", "client", "compare", "git_diff", "kind", "paths", "server",
        ],
    ),
    // The agent's way into the window: it knows no window, desk or transport of the app's.
    ("agent", &[]),
    // Test support: a test's own server, and the stand-in localixd that serves its terminals,
    // which is the terminal's, beside the client that speaks to the real one.
    ("harness", &["client", "terminal"]),
];

/// Real dependencies the module map does not draw, each with its reason. One that is gone fails
/// the test, so none outlives its reason.
pub(crate) const EXCEPTIONS: &[(&str, &str, &str)] = &[
    (
        "browser",
        "layout",
        "the window draws a split tab by the layout's own tree and its geometry",
    ),
    (
        "client",
        "server",
        "`initialize` names this build as the server computes it",
    ),
];
