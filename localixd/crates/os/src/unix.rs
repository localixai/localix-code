//! Unix (macOS and Linux): every port of this crate as these systems have it. The daemon's files
//! are 0600 and its folders 0700 (S4), a file is its device and inode, the person's places are
//! `HOME` and the XDG variables, and their shell is `SHELL` with zsh and bash made to say their
//! marks. The trash is the system's on macOS (Finder's, put back from there) and the
//! freedesktop.org one elsewhere.

mod checked;
mod files;
mod machine;
mod moves;
mod places;
mod shell;
pub mod sockets;
mod tools;
mod trash;

/// The Unix implementation of every port.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Unix;
