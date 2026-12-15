//! The person's projects: the folders they opened, one list kept by the daemon so every client of
//! the machine (the app, an editor, a phone, a browser) shows the same recent and pinned projects
//! (D5), and the folders a client holds open, which the daemon keeps warm for it.
//!
//! A project is named by its root: the nearest folder at or above the folder opened that holds
//! `.git`, else that folder itself, an absolute path to a folder that exists (S2), by its real
//! path. Which roots a device sees is decided by `files.read` on each (S1).

use serde::{Deserialize, Serialize};

use crate::ext::files::Root;
use crate::time::Timestamp;
use crate::wire::{Meta, present};

/// The most projects the daemon keeps. Past it, the one opened longest ago that is not pinned
/// goes (S6): a recent list, not a person's choice to keep.
pub const PROJECTS_MAX: usize = 100;

/// The most projects pinned at once. A pin past it is refused, never another unpinned: a pin is
/// a person's choice and goes only by their word.
pub const PINNED_MAX: usize = 32;

/// One project, as the list shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct Project {
    /// Its root, by its real path.
    pub path: Root,
    /// The root's own name: its last segment.
    pub name: String,
    /// Whether the person pinned it.
    pub pinned: bool,
    /// When a client last opened it.
    pub opened_at: Timestamp,
    /// Whether its root holds `.git` (a repository's top).
    pub repo: bool,
}

/// `_ai.localix/projects/list`'s, `/pin`'s and `/forget`'s result: the projects after the call,
/// the pinned first in the order pinned, then the rest, the last opened first.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct ProjectsListResult {
    /// The projects the device may read.
    pub projects: Vec<Project>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/projects/open`'s, `/close`'s and `/forget`'s params: one folder.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct ProjectsPathParams {
    /// The folder: for `open` any folder of the project, for `close` and `forget` its root as
    /// the list names it.
    pub path: Root,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/projects/open`'s result: the project opened.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct ProjectsOpenResult {
    /// The project, its root found from the folder given.
    pub project: Project,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/projects/pin`'s params: pin a project, or take its pin away.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct ProjectsPinParams {
    /// Its root, as the list names it.
    pub path: Root,
    /// Whether it is pinned after the call.
    pub pinned: bool,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/projects/changed`: the projects after a change.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct ProjectsChanged {
    /// The projects the connection's device may read, in the list's order.
    pub projects: Vec<Project>,
}

crate::wire::objects!(
    Project,
    ProjectsListResult,
    ProjectsPathParams,
    ProjectsOpenResult,
    ProjectsPinParams,
    ProjectsChanged,
);
