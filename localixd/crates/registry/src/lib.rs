//! The ACP registry, layer 1 and sans-IO (AGENTS.md R2, P1): an entry parsed ([`parse`]), what
//! it becomes on this machine ([`definition`]: a build with its SHA-256, or an npx or uvx package
//! pinned to one version; [`npm`]: a package that is one script, installed against its SHA-512
//! and run with `node`; [`npm_lock`]: the builds for this machine among what it needs), what a
//! downloaded build may be and hold ([`archive`]), the registry's cache in the daemon's home
//! ([`cache`]), and which agents are installed already, decided over a snapshot of PATH and the
//! folders it leads to ([`detect`], [`look`]) that the shell reads with `localixd-fs` (every read
//! bounded at 2 s). Fetching is `localixd-http`'s, reading and unpacking an archive
//! `localixd-fs`'s (its members checked here first), both driven by the shell.
//!
//! A general program (an interpreter, a package manager) is never taken as an agent found here, by
//! a list of data (`data/general.json`). Agents submitted to the registry and not listed yet are added to what it reads ([`extra`]).
//! Which registry agents are an adapter for an agent installed on its own is data
//! ([`adapters`]), so the shell adds one when that agent is on PATH, with npm, and with a
//! Node.js of its own ([`node`]) where the person has none. How an agent signs in in a terminal,
//! which the registry does not say either, is data too ([`sign_in`]).
//!
//! Installing, and the I/O of the archive and the cache, are the shell's
//! (`crates/localixd/src/registry.rs`).

pub mod adapters;
pub mod archive;
pub mod cache;
pub mod definition;
pub mod detect;
pub mod entry;
pub mod extra;
pub mod look;
pub mod names;
pub mod node;
pub mod npm;
pub mod npm_lock;
pub mod parse;
pub mod path;
pub mod platform;
pub mod rank;
pub mod sign_in;

mod detect_binary;
mod detect_package;
mod general;
mod path_index;
mod shim;

pub use detect::{Answer, DetectMachine, Detected, Detection, How, detect, detect_with};
pub use entry::{Entry, Platform, REGISTRY_URL};
pub use look::{FileEntry, FileStat, Read, Snapshot};
pub use parse::{Parsed, parse_entry, parse_registry};
pub use shim::shim_paths;
