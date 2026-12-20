//! Bounded reads the core asks for and their answers: a session's folder, a session file's print,
//! the files family's calls, the machine's and the daemon's facts, the daemon's log, a harness's
//! program asked for its usage and a process's lineage; `localixd-fs` reads and `localixd-files`
//! decides.

use localixd_contracts::ext::manage::RegistryAgent;

use super::ask::{Ask, AskFailure};
use super::daemon_facts::{DaemonFacts, LogAsk, LogTail};
use super::files_call::{FilesCall, FilesDone, FilesFailure};
use super::harness_change::{ChangeFailure, HarnessChange};
use super::machine_facts::MachineFacts;

/// A read the core asks for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReadCall {
    /// Whether an absolute path is a folder on this machine, and its real path (links
    /// resolved): every harness is handed a session's folder by its real path, as each stores and
    /// filters by folder its own way.
    Folder(String),
    /// The project of a folder (`_ai.localix/projects/open`): the folder's real path, then the
    /// nearest folder at or above it that holds `.git`, never looking above the person's home,
    /// else the folder itself.
    Project(String),
    /// Which file is at a path now and how it ends ([`Print`]): a harness's session file,
    /// compared with the print the sessions kept to tell whether it changed.
    Print(String),
    /// A session file's new lines since the last read (`lines.rs`).
    Lines(super::LinesAsk),
    /// Last activity timestamps from the tails of a harness's session files (`lines.rs`).
    SessionTimes(super::SessionTimesAsk),
    /// A call on a folder's files (`_ai.localix/files/*`): a read, or a change the shell makes
    /// atomically (`FilesOp`).
    Files(Box<FilesCall>),
    /// What this machine is (`_ai.localix/machine/info`).
    Machine,
    /// What the daemon is and where it keeps its things (`_ai.localix/daemon/info`).
    Daemon,
    /// The last lines of the daemon's own log (`_ai.localix/daemon/logs`).
    Log(LogAsk),
    /// Every harness checked against this machine again (`_ai.localix/harnesses/refresh`): the
    /// registry fetched and the agents installed here found again, then each command and
    /// version, as at boot. `network`: the registry fetched again (a client's refresh), else
    /// the machine alone (a change heard in an install folder).
    Harnesses {
        /// Whether the registry is fetched again.
        network: bool,
    },
    /// A client's change of the harnesses (`_ai.localix/harnesses/add`, `harnesses/remove`),
    /// made before the check that follows it; its step is reported as the warm-up's are.
    HarnessChange(HarnessChange),
    /// Every agent the ACP registry lists, fetched now, as this machine would take each
    /// (`_ai.localix/harnesses/available`).
    RegistryAgents,
    /// A harness's own program asked for its usage over stdio (its `limits`' `ask`, S8), within
    /// a deadline the shell keeps (S6).
    Ask(Box<Ask>),
    /// The process of this id and the processes above it, nearest first, at most
    /// [`LINEAGE`](crate::terminals::LINEAGE) above it (`_ai.localix/terminals/ofProcess`).
    Lineage(u32),
}

impl ReadCall {
    /// The answer of a read that ended before it said anything (its task panicked or was
    /// stopped): nothing known, or `why`, in the shape its call is answered, so the request that
    /// waits on it is answered rather than held (LXD-048).
    #[must_use]
    pub fn failed(&self, why: &str) -> ReadAnswer {
        let why = why.to_owned();
        match self {
            Self::Folder(_) => ReadAnswer::Folder(FolderRead::Missing),
            Self::Project(_) => ReadAnswer::Project(ProjectRead::Missing),
            Self::Print(_) => ReadAnswer::Print(None),
            Self::Lines(_) => ReadAnswer::Lines(None),
            Self::SessionTimes(_) => ReadAnswer::SessionTimes(std::collections::BTreeMap::new()),
            Self::Files(_) => ReadAnswer::Files(Err(FilesFailure::Failed(why))),
            Self::Machine => ReadAnswer::Machine(None),
            Self::Daemon => ReadAnswer::Daemon(Err(why)),
            Self::Log(_) => ReadAnswer::Log(Err(why)),
            Self::Harnesses { .. } => ReadAnswer::Harnesses(Err(why)),
            Self::HarnessChange(_) => ReadAnswer::HarnessChanged(Err(ChangeFailure::Failed(why))),
            Self::RegistryAgents => ReadAnswer::RegistryAgents(Err(why)),
            Self::Ask(_) => ReadAnswer::Asked(Err(AskFailure::NotStarted(why))),
            Self::Lineage(pid) => ReadAnswer::Lineage(vec![*pid]),
        }
    }
}

/// A read's answer.
#[derive(Debug, Clone, PartialEq)]
pub enum ReadAnswer {
    /// What the path of a [`ReadCall::Folder`] is.
    Folder(FolderRead),
    /// What the folder of a [`ReadCall::Project`] is.
    Project(ProjectRead),
    /// What the file of a [`ReadCall::Print`] is now; `None` when no regular file is there, or
    /// the machine would not say (either is a file not known unchanged).
    Print(Option<Print>),
    /// What a [`ReadCall::Lines`] read; `None` when no regular file is there or it cannot be read.
    Lines(Option<super::Lines>),
    /// Last activity timestamp per harness session id found by [`ReadCall::SessionTimes`].
    SessionTimes(std::collections::BTreeMap<String, String>),
    /// What a [`ReadCall::Files`] did, or why not.
    Files(Result<FilesDone, FilesFailure>),
    /// What a [`ReadCall::Machine`] found, or `None` if no facts could be assembled (D3).
    Machine(Option<Box<MachineFacts>>),
    /// What a [`ReadCall::Daemon`] found, or why the shell could not say.
    Daemon(Result<Box<DaemonFacts>, String>),
    /// What a [`ReadCall::Log`] found, or why the log's file could not be read (a missing file
    /// is no entries, not an error).
    Log(Result<LogTail, String>),
    /// What a [`ReadCall::Harnesses`] found, every harness as at boot; or why the check could
    /// not be made (a `harnesses.toml` that no longer reads).
    Harnesses(Result<Vec<crate::harnesses::HarnessEntry>, String>),
    /// What a [`ReadCall::HarnessChange`] did: what the person should know of it, a line each;
    /// or why it was not made.
    HarnessChanged(Result<Vec<String>, ChangeFailure>),
    /// What a [`ReadCall::RegistryAgents`] found, or why the registry could not be read.
    RegistryAgents(Result<Vec<RegistryAgent>, String>),
    /// What a [`ReadCall::Ask`]'s program answered last: its `result`; or why there was none.
    Asked(Result<serde_json::Value, AskFailure>),
    /// What a [`ReadCall::Lineage`] found: the process and those above it, nearest first (the
    /// process alone when the system says none above it, or cannot be read).
    Lineage(Vec<u32>),
}

/// Which file a path is and how it ends: two prints differ when the file was replaced (another
/// `dev` or `ino`), grew or shrank, or had its last bytes rewritten.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Print {
    /// The device it is on.
    pub dev: u64,
    /// Its inode on that device.
    pub ino: u64,
    /// Its size in bytes.
    pub size: u64,
    /// The SHA-256 of its last `min(size, 4096)` bytes.
    pub tail: [u8; 32],
}

/// What a path asked as a folder turned out to be.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FolderRead {
    /// A folder, by its real path.
    Real(String),
    /// Nothing is there.
    Missing,
    /// Something other than a folder is there.
    NotAFolder,
}

/// What a project's root is to the person, as the shell read it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RootKind {
    /// A folder of the person's: listed, and warm while a client holds it.
    Folder,
    /// The person's home: listed, never kept warm (it holds everything).
    Home,
    /// A folder the daemon made for a client (the browser's chats), or one inside it: the
    /// client's own working place, not one of the person's projects, so never listed, held or
    /// told to the other clients.
    Made,
}

/// What a folder asked as a project turned out to be.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ProjectRead {
    /// A folder: its project's root by its real path, and what the root is.
    Root {
        /// The root.
        path: String,
        /// Whether it holds `.git`.
        repo: bool,
        /// What the root is to the person.
        kind: RootKind,
    },
    /// Nothing is there.
    Missing,
    /// Something other than a folder is there.
    NotAFolder,
}
