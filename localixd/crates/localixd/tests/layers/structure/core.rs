//! The core's own layers, module by module (LS-ARCH-1, LS-ARCH-4): which top module of
//! `crates/core` may name which. The order of the rows is the order of the layers, the lowest
//! first. A module takes its row here before it is written.

/// What needs nothing of the core: values, small stores of them and rules over one of them.
const KIT: &[&str] = &[
    "boundary", "clock", "entry", "ids", "light", "lru", "numbered", "peers",
];

/// What the core says to the shell and hears from it.
const PORTS: &[&str] = &["effect", "io", "input"];

/// What every family is made with: its trait, the calls' reading, the world it is lent.
const FRAME: &[&str] = &["machine", "route", "world"];

/// What every family may name beside: who may do what, the folder a call names, and the
/// harnesses' pool.
const SHARED: &[&str] = &["access", "folder", "harnesses"];

/// A family's `Event` is told to every other (`machine::Event`), so any may name it, and what it
/// carries by the module it is written in.
pub(super) const TOLD: [&str; 2] = ["Event", "event"];

/// Which modules a module may name, by the groups they are in.
#[derive(Debug, Clone, Copy)]
pub(super) enum May {
    /// Modules of these groups.
    Name(&'static [&'static [&'static str]]),
    /// Any: a registry, closed over every family, or the root.
    All,
}

/// Every top module of the core.
pub(super) const MODULES: &[(&str, May)] = &[
    ("boundary", May::Name(&[])),
    ("clock", May::Name(&[])),
    ("entry", May::Name(&[])),
    ("ids", May::Name(&[])),
    ("light", May::Name(&[])),
    ("lru", May::Name(&[])),
    ("numbered", May::Name(&[])),
    ("peers", May::Name(&[])),
    ("io", May::Name(&[KIT])),
    ("effect", May::Name(&[KIT, &["io"]])),
    // A frame is read into its family's call before the core sees it, so the input names the
    // registry of calls.
    ("input", May::Name(&[KIT, &["io", "route"]])),
    // The registries: closed enums over every family, so the compiler tells what a new one lacks.
    ("machine", May::All),
    ("route", May::All),
    ("world", May::Name(&[KIT, PORTS, &["machine"], SHARED])),
    ("access", May::Name(&[KIT, PORTS, FRAME])),
    ("folder", May::Name(&[PORTS, &["access"]])),
    ("harnesses", May::Name(&[KIT, PORTS, FRAME, &["access"]])),
    ("account", FAMILY),
    ("auth", FAMILY),
    ("cancel", FAMILY),
    ("computer", FAMILY),
    ("daemon", FAMILY),
    ("files", FAMILY),
    ("git", FAMILY),
    ("host", FAMILY),
    ("index", FAMILY),
    ("models", FAMILY),
    ("prefs", FAMILY),
    ("projects", FAMILY),
    ("protocol", FAMILY),
    ("queue", FAMILY),
    ("screens", FAMILY),
    // The client's tools a chat's harness reaches: the sessions own it, and it knows none of them.
    ("bridge", FAMILY),
    (
        "sessions",
        May::Name(&[KIT, PORTS, FRAME, SHARED, &["bridge"]]),
    ),
    ("terminals", FAMILY),
    ("usage", FAMILY),
    ("work", FAMILY),
    ("core", May::All),
];

/// A family names no other: what one learns that another needs is an event, and what two share
/// moves to a module below both.
const FAMILY: May = May::Name(&[KIT, PORTS, FRAME, SHARED]);

impl May {
    pub(super) fn name(self, module: &str) -> bool {
        match self {
            Self::All => true,
            Self::Name(groups) => groups.iter().any(|group| group.contains(&module)),
        }
    }
}
