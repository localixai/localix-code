//! The slots of the I/O the core will ask for and hear about beyond clients, harnesses and the
//! store: bounded reads and git (the files, git and machine calls, a harness's program asked for
//! its usage) and watches (the session index's
//! outside changes). Each is fixed in [`Input`](crate::Input) and [`Effect`](crate::Effect) now so
//! the family that fills it touches only its own file here; until then each is a type with no
//! value, which the shell matches with an empty `match` and so can never be handed.

mod account;
mod ask;
mod daemon_facts;
mod devices;
mod files;
mod files_call;
mod git;
mod harness_change;
mod lines;
mod machine_facts;
mod mcp;
mod terminal;
mod watch;

pub use account::{AccountAnswer, AccountAsk, TrustAsk};
pub use ask::{ASK_LINES, Ask, AskCall, AskFailure, Conversation, Heard};
pub use daemon_facts::{DaemonFacts, LogAsk, LogTail};
pub use devices::{DevicesAnswer, DevicesAsk};
pub use files::{FolderRead, Print, ProjectRead, ReadAnswer, ReadCall, RootKind};
pub use files_call::{FileRead, FilesCall, FilesDone, FilesFailure, FilesOp, ReadSlice};
pub use git::{GitAnswer, GitCall, GitDone, GitFailure, GitMaking, GitOp, GitPaths};
pub use harness_change::{ChangeFailure, HarnessChange};
pub use lines::{LINES_MOST_BYTES, Lines, LinesAsk, LinesPlace, SessionTimesAsk};
pub use machine_facts::MachineFacts;
pub use mcp::{McpCall, McpCallId, McpReply};
pub use terminal::Typing;
pub use terminal::{Bytes, Foreground, TerminalCall, TerminalEvent, TerminalOpen, TerminalSize};
pub use watch::{ListingCall, WatchCall, WatchEvent};
