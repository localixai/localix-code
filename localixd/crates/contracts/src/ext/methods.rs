//! Every `_ai.localix/*` method, one list: each is a marker type whose [`Call`] names its params
//! and its result, a member of the closed [`Method`], and a variant of [`Request`], the call as the
//! daemon parses it. A method added to the list has all three, and `tests/schema.rs` fails until
//! the exported schema names it with the same shapes.

use serde::Serialize;
use serde::de::DeserializeOwned;

use crate::access::{AccessAskParams, AccessAskResult};
use crate::ext::Bare;
use crate::ext::account::{
    AuthBeginParams, AuthBeginResult, AuthCancelParams, AuthSignOutResult, AuthStatusResult,
};
use crate::ext::browser::{BrowserCallParams, BrowserCallResult, BrowserServeParams};
use crate::ext::computer::{
    ComputerBeginParams, ComputerBeginResult, ComputerEndParams, ComputerStatus,
    ComputerStatusParams,
};
use crate::ext::daemon::{
    DaemonInfoResult, DaemonLogsFollowParams, DaemonLogsParams, DaemonLogsResult,
};
use crate::ext::devices::{
    DevicesInviteParams, DevicesInviteResult, DevicesListResult, DevicesRevokeParams,
};
use crate::ext::files::{
    AtEntry, FilesCopyParams, FilesDeleteParams, FilesListParams, FilesListResult, FilesReadParams,
    FilesReadResult, FilesRenameParams, FilesSearchParams, FilesSearchResult, FilesWriteParams,
    FilesWriteResult, InRoot,
};
use crate::ext::git::{
    GitApplyParams, GitBranchesResult, GitCheckoutParams, GitCommitParams, GitCommitResult,
    GitDiffParams, GitDiffResult, GitDiscardParams, GitLogParams, GitLogResult, GitPatchParams,
    GitPatchResult, GitPathsParams, GitRepositoriesResult, GitShowParams, GitShowResult,
    GitStatusParams, GitStatusResult,
};
use crate::ext::harnesses::{HarnessesListResult, HarnessesRefreshResult};
use crate::ext::machine::MachineInfoResult;
use crate::ext::machines::MachinesListResult;
use crate::ext::manage::{
    HarnessesAddParams, HarnessesAddResult, HarnessesAvailableResult, HarnessesRemoveParams,
    HarnessesRemoveResult,
};
use crate::ext::models::{ModelsFavoriteParams, ModelsFavoritesResult};
use crate::ext::prefs::{PrefsResult, PrefsSetParams};
use crate::ext::projects::{
    ProjectsListResult, ProjectsOpenResult, ProjectsPathParams, ProjectsPinParams,
};
use crate::ext::queue::{
    QueueGetResult, QueueKeyParams, QueueNowParams, QueueNowResult, QueuePutParams, QueuePutResult,
    QueueRemoveResult, QueueResumeParams,
};
use crate::ext::remote::RemoteSetParams;
use crate::ext::screens::{
    ScreenParams, Screens, ScreensCreateParams, ScreensCreateResult, ScreensOpenResult,
};
use crate::ext::sessions::{
    SessionHistoryParams, SessionHistoryResult, SessionRenameParams, SessionStepParams,
    SessionStepResult, SessionsSinceParams, SessionsSinceResult,
};
use crate::ext::terminal_input::TerminalsInputParams;
use crate::ext::terminal_read::{
    TerminalsSnapshotResult, TerminalsTextParams, TerminalsTextResult, TerminalsWaitParams,
    TerminalsWaitResult,
};
use crate::ext::terminal_view::{
    TerminalsCopyResult, TerminalsFindParams, TerminalsFindResult, TerminalsLinkAtParams,
    TerminalsLinkAtResult, TerminalsScrollToParams, TerminalsSelectParams,
};
use crate::ext::terminals::{
    TerminalRef, TerminalsListResult, TerminalsOfProcessParams, TerminalsOfProcessResult,
    TerminalsOpenParams, TerminalsOpenResult, TerminalsResizeParams, TerminalsScrollParams,
};
use crate::ext::trust::{
    TrustApproveParams, TrustApproveResult, TrustDenyParams, TrustEnrollKeyParams,
    TrustEnrollKeyResult, TrustJoinParams, TrustRemoveParams, TrustRenameParams,
    TrustRequestsResult, TrustState,
};
use crate::ext::usage::UsageListResult;
use crate::ext::work::{
    WorkCreateParams, WorkDeleteParams, WorkDeleteResult, WorkExportParams, WorkExportResult,
    WorkGetParams, WorkLimitParams, WorkLimitResult, WorkListParams, WorkListResult, WorkResult,
    WorkSinceParams, WorkSinceResult, WorkUpdateParams,
};

/// A value of the wire: what every params, result and notification type is.
pub trait Shape:
    Serialize + DeserializeOwned + Clone + PartialEq + std::fmt::Debug + 'static
{
}

impl<T: Serialize + DeserializeOwned + Clone + PartialEq + std::fmt::Debug + 'static> Shape for T {}

/// One method of ours: its name on the wire, what it is given and what it answers.
pub trait Call {
    /// The method's name, `_ai.localix/...`.
    const NAME: &'static str;
    /// What it is given.
    type Params: Shape;
    /// What it answers.
    type Result: Shape;
}

/// Why a call of ours did not parse.
#[derive(Debug, thiserror::Error)]
pub enum RequestError {
    /// No method of ours has the name.
    #[error("no method of ours is named {0:?}")]
    Unknown(String),
    /// The params are not what the method takes (`-32602`).
    #[error("the params of {method} are not what it takes")]
    Params {
        /// The method.
        method: &'static str,
        /// What was wrong.
        #[source]
        source: serde_json::Error,
    },
}

macro_rules! methods {
    ($($(#[$doc:meta])* $marker:ident = $name:literal: $params:ty => $result:ty;)*) => {
        $(
            $(#[$doc])*
            #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
            pub struct $marker;

            impl Call for $marker {
                const NAME: &'static str = $name;
                type Params = $params;
                type Result = $result;
            }
        )*

        /// Every method of ours a client calls on the daemon, in the contract's order.
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
        pub enum Method {
            $($(#[$doc])* $marker,)*
        }

        impl Method {
            /// Every method, in the contract's order.
            pub const ALL: &'static [Self] = &[$(Self::$marker),*];

            /// The method's name on the wire.
            #[must_use]
            pub const fn name(self) -> &'static str {
                match self {
                    $(Self::$marker => $name,)*
                }
            }

            /// The method of ours with this name.
            #[must_use]
            pub fn from_name(name: &str) -> Option<Self> {
                match name {
                    $($name => Some(Self::$marker),)*
                    _ => None,
                }
            }
        }

        /// A call of ours, its params parsed.
        #[derive(Debug, Clone, PartialEq)]
        pub enum Request {
            $($(#[$doc])* $marker($params),)*
        }

        impl Request {
            /// The call of `method` with `params` (JSON text): no params, or `null`, is `{}`.
            ///
            /// # Errors
            /// [`RequestError::Unknown`] for a name no method of ours has, and
            /// [`RequestError::Params`] for params the method does not take.
            pub fn parse(method: &str, params: Option<&str>) -> Result<Self, RequestError> {
                let method = Method::from_name(method)
                    .ok_or_else(|| RequestError::Unknown(method.to_owned()))?;
                let params = params.filter(|text| text.trim() != "null").unwrap_or("{}");
                let refused = |source| RequestError::Params { method: method.name(), source };
                match method {
                    $(Method::$marker => serde_json::from_str(params).map(Self::$marker),)*
                }
                .map_err(refused)
            }

            /// The params as JSON text, as a client writes the call.
            ///
            /// # Errors
            /// What `serde_json` fails with writing them (it does not, for these types).
            pub fn params_text(&self) -> Result<String, serde_json::Error> {
                match self {
                    $(Self::$marker(params) => serde_json::to_string(params),)*
                }
            }

            /// Which method it calls.
            #[must_use]
            pub const fn method(&self) -> Method {
                match self {
                    $(Self::$marker(_) => Method::$marker,)*
                }
            }
        }

        /// Visits every method, in the contract's order.
        pub(crate) fn each_method(visit: &mut impl crate::ext::contract::Visit) {
            $(visit.method::<$marker>();)*
        }
    };
}

methods! {
    /// Every harness the daemon knows, as it last checked them on this machine.
    HarnessesList = "_ai.localix/harnesses/list": Bare => HarnessesListResult;
    /// Checks every harness again now, answering the new list with the ids that changed.
    HarnessesRefresh = "_ai.localix/harnesses/refresh": Bare => HarnessesRefreshResult;
    /// Every agent the ACP registry lists, and how each would be installed here.
    HarnessesAvailable = "_ai.localix/harnesses/available": Bare => HarnessesAvailableResult;
    /// Adds one of the registry's agents, then checks every harness again.
    HarnessesAdd = "_ai.localix/harnesses/add": HarnessesAddParams => HarnessesAddResult;
    /// Takes an added agent away, then checks every harness again.
    HarnessesRemove = "_ai.localix/harnesses/remove": HarnessesRemoveParams => HarnessesRemoveResult;
    /// The entries of one folder inside a root, folders first, each by name.
    FilesList = "_ai.localix/files/list": FilesListParams => FilesListResult;
    /// One file: its text when it is text and small enough, and always its size and hash.
    FilesRead = "_ai.localix/files/read": FilesReadParams => FilesReadResult;
    /// Writes a file whole, atomically, over the version `base` names.
    FilesWrite = "_ai.localix/files/write": FilesWriteParams => FilesWriteResult;
    /// Makes a folder, and the folders above it that are missing.
    FilesMkdir = "_ai.localix/files/mkdir": AtEntry => Bare;
    /// Renames or moves an entry inside the root, never over something that exists.
    FilesRename = "_ai.localix/files/rename": FilesRenameParams => Bare;
    /// Copies a file, a folder with what it holds, or a link as a link inside the root, never
    /// over something that exists.
    FilesCopy = "_ai.localix/files/copy": FilesCopyParams => Bare;
    /// Deletes an entry for good, a folder with anything in it only with `recursive`; or moves it
    /// to the person's trash with `trash`.
    FilesDelete = "_ai.localix/files/delete": FilesDeleteParams => Bare;
    /// Files and folders whose names match a query, best first.
    FilesSearch = "_ai.localix/files/search": FilesSearchParams => FilesSearchResult;
    /// Sends this connection `_ai.localix/files/changed` for the root.
    FilesWatch = "_ai.localix/files/watch": InRoot => Bare;
    /// Stops the changes of a root reaching this connection.
    FilesUnwatch = "_ai.localix/files/unwatch": InRoot => Bare;
    /// The folder's repository: branch, upstream distance and every changed file.
    GitStatus = "_ai.localix/git/status": GitStatusParams => GitStatusResult;
    /// One file's unified diff.
    GitDiff = "_ai.localix/git/diff": GitDiffParams => GitDiffResult;
    /// The local branches, the one checked out, and how far each is from its upstream.
    GitBranches = "_ai.localix/git/branches": InRoot => GitBranchesResult;
    /// A page of the commits reachable from the head, newest first.
    GitLog = "_ai.localix/git/log": GitLogParams => GitLogResult;
    /// Puts the paths as they are in the work tree into the index.
    GitStage = "_ai.localix/git/stage": GitPathsParams => Bare;
    /// Takes the paths out of the index back to the head.
    GitUnstage = "_ai.localix/git/unstage": GitPathsParams => Bare;
    /// Commits what is staged with the person's own git identity and hooks.
    GitCommit = "_ai.localix/git/commit": GitCommitParams => GitCommitResult;
    /// Switches to an existing local branch.
    GitCheckout = "_ai.localix/git/checkout": GitCheckoutParams => Bare;
    /// Throws away the work tree changes of the paths.
    GitDiscard = "_ai.localix/git/discard": GitDiscardParams => Bare;
    /// Stages, unstages or reverts one change block of a file.
    GitApply = "_ai.localix/git/apply": GitApplyParams => Bare;
    /// Undoes the last commit, its changes left staged.
    GitUncommit = "_ai.localix/git/uncommit": InRoot => Bare;
    /// Makes a local branch at the head and switches to it.
    GitBranch = "_ai.localix/git/branch": GitCheckoutParams => Bare;
    /// Fetches from the remotes.
    GitFetch = "_ai.localix/git/fetch": InRoot => Bare;
    /// Pulls the branch's upstream into it.
    GitPull = "_ai.localix/git/pull": InRoot => Bare;
    /// Pushes the branch to its upstream, or to the remote, making it the upstream.
    GitPush = "_ai.localix/git/push": InRoot => Bare;
    /// Makes the folder a repository.
    GitInit = "_ai.localix/git/init": InRoot => Bare;
    /// The uncommitted (or staged) changes under the folder as one patch.
    GitPatch = "_ai.localix/git/patch": GitPatchParams => GitPatchResult;
    /// One commit: its header, what it touched and its patch.
    GitShow = "_ai.localix/git/show": GitShowParams => GitShowResult;
    /// The repositories under the folder.
    GitRepositories = "_ai.localix/git/repositories": InRoot => GitRepositoriesResult;
    /// Each harness's usage as it last said it.
    UsageList = "_ai.localix/usage/list": Bare => UsageListResult;
    /// Each harness's usage as the board holds it now: nothing is read, a harness tells its own.
    UsageRefresh = "_ai.localix/usage/refresh": Bare => UsageListResult;
    /// Sends this connection `_ai.localix/usage/changed`.
    UsageWatch = "_ai.localix/usage/watch": Bare => Bare;
    /// Stops `_ai.localix/usage/changed` reaching this connection.
    UsageUnwatch = "_ai.localix/usage/unwatch": Bare => Bare;
    /// The machine's system, processor, name and memory, and the daemon's version and uptime.
    MachineInfo = "_ai.localix/machine/info": Bare => MachineInfoResult;
    /// Gives a session the person's title.
    SessionRename = "_ai.localix/session/rename": SessionRenameParams => Bare;
    /// A page of the history the daemon keeps of a session, older than a mark.
    SessionHistory = "_ai.localix/session/history": SessionHistoryParams => SessionHistoryResult;
    /// One step of a session whole, its heavy parts with it.
    SessionStep = "_ai.localix/session/step": SessionStepParams => SessionStepResult;
    /// Puts a prompt in a session's queue: sent at once when nothing is before it.
    QueuePut = "_ai.localix/queue/put": QueuePutParams => QueuePutResult;
    /// One prompt of a queue whole.
    QueueGet = "_ai.localix/queue/get": QueueKeyParams => QueueGetResult;
    /// Takes a prompt out of a queue, when it was not sent.
    QueueRemove = "_ai.localix/queue/remove": QueueKeyParams => QueueRemoveResult;
    /// Sends a prompt of a queue next and now: the running turn is stopped for it.
    QueueNow = "_ai.localix/queue/now": QueueNowParams => QueueNowResult;
    /// Lets a queue that stands go on.
    QueueResume = "_ai.localix/queue/resume": QueueResumeParams => Bare;
    /// The changes to the session list after a cursor.
    SessionsSince = "_ai.localix/sessions/since": SessionsSinceParams => SessionsSinceResult;
    /// Holds a one-time invite for one more browser.
    DevicesInvite = "_ai.localix/devices/invite": DevicesInviteParams => DevicesInviteResult;
    /// This machine's devices and the profiles an invite may name.
    DevicesList = "_ai.localix/devices/list": Bare => DevicesListResult;
    /// Revokes a device: its tokens or key and its grant go, and its live connections close.
    DevicesRevoke = "_ai.localix/devices/revoke": DevicesRevokeParams => Bare;
    /// Changes one device's grant on this machine: its role, its shell, its folders, its name.
    DevicesSet = "_ai.localix/devices/set": crate::ext::roles::DevicesSetParams => Bare;
    /// Opens a terminal running what its source names, in a folder; the opener is attached.
    TerminalsOpen = "_ai.localix/terminals/open": TerminalsOpenParams => TerminalsOpenResult;
    /// Every open terminal this device may reach.
    TerminalsList = "_ai.localix/terminals/list": Bare => TerminalsListResult;
    /// The connection hears what every terminal it may reach says beyond its screen (title,
    /// folder, bell, notice, status, step, foreground, exit), without attaching to any.
    TerminalsFollow = "_ai.localix/terminals/follow": Bare => Bare;
    /// The connection hears no more of the terminals it does not view.
    TerminalsUnfollow = "_ai.localix/terminals/unfollow": Bare => Bare;
    /// Sends this connection a full frame of a terminal's screen, then a frame as it changes.
    TerminalsAttach = "_ai.localix/terminals/attach": TerminalRef => Bare;
    /// Stops a terminal's frames reaching this connection; the terminal runs on.
    TerminalsDetach = "_ai.localix/terminals/detach": TerminalRef => Bare;
    /// Types key events, text, pastes, the mouse, the wheel and focus into a terminal, encoded as
    /// its program asked; a frame follows at once.
    TerminalsInput = "_ai.localix/terminals/input": TerminalsInputParams => Bare;
    /// Gives a terminal a new size; its program is told (SIGWINCH).
    TerminalsResize = "_ai.localix/terminals/resize": TerminalsResizeParams => Bare;
    /// Moves the rows this connection is shown through the terminal's history.
    TerminalsScroll = "_ai.localix/terminals/scroll": TerminalsScrollParams => Bare;
    /// Shows this connection a row of the terminal's history first, or the screen again.
    TerminalsScrollTo = "_ai.localix/terminals/scrollTo": TerminalsScrollToParams => Bare;
    /// Starts, grows or ends this connection's selection, or selects a word, a line or all.
    TerminalsSelect = "_ai.localix/terminals/select": TerminalsSelectParams => Bare;
    /// The text this connection has selected, as it is copied.
    TerminalsCopy = "_ai.localix/terminals/copy": TerminalRef => TerminalsCopyResult;
    /// A step of this connection's find: a text looked for, the next match or the one before.
    TerminalsFind = "_ai.localix/terminals/find": TerminalsFindParams => TerminalsFindResult;
    /// What a cell this connection is shown links to.
    TerminalsLinkAt = "_ai.localix/terminals/linkAt": TerminalsLinkAtParams => TerminalsLinkAtResult;
    /// A terminal's text: the screen or the last rows of its history, bounded.
    TerminalsText = "_ai.localix/terminals/text": TerminalsTextParams => TerminalsTextResult;
    /// A terminal's whole screen as a full frame, without attaching.
    TerminalsSnapshot = "_ai.localix/terminals/snapshot": TerminalRef => TerminalsSnapshotResult;
    /// A wait for a text, a prompt, a command's end or the program's end, with a timeout.
    TerminalsWait = "_ai.localix/terminals/wait": TerminalsWaitParams => TerminalsWaitResult;
    /// Clears a terminal's history; its screen stays and its viewers are sent it whole.
    TerminalsClear = "_ai.localix/terminals/clear": TerminalRef => Bare;
    /// The terminal whose program's process tree holds a process of this machine.
    TerminalsOfProcess = "_ai.localix/terminals/ofProcess": TerminalsOfProcessParams => TerminalsOfProcessResult;
    /// Ends a terminal's program and everything it started, and forgets the terminal.
    TerminalsClose = "_ai.localix/terminals/close": TerminalRef => Bare;
    /// The models the person starred, in the order they were starred.
    ModelsFavorites = "_ai.localix/models/favorites": Bare => ModelsFavoritesResult;
    /// Stars a model or takes its star away; answers the list after the call.
    ModelsFavorite = "_ai.localix/models/favorite": ModelsFavoriteParams => ModelsFavoritesResult;
    /// Every setting the person's clients keep, by key.
    PrefsGet = "_ai.localix/prefs/get": Bare => PrefsResult;
    /// Gives a key a value, or takes it away with `null`; answers every setting after the call.
    PrefsSet = "_ai.localix/prefs/set": PrefsSetParams => PrefsResult;
    /// A page of one project's tasks, the last changed first.
    WorkList = "_ai.localix/work/list": WorkListParams => WorkListResult;
    /// One task.
    WorkGet = "_ai.localix/work/get": WorkGetParams => WorkResult;
    /// Makes a task in a project, once per operation; answers it.
    WorkCreate = "_ai.localix/work/create": WorkCreateParams => WorkResult;
    /// Renames, archives or restores a task read at a revision, gives it a chat or takes it off,
    /// moves it on the board, sets its note, worker, block or result or comments on it, once per
    /// operation; answers it.
    WorkUpdate = "_ai.localix/work/update": WorkUpdateParams => WorkResult;
    /// Deletes a task read at a revision, once per operation; its chat and files stay.
    WorkDelete = "_ai.localix/work/delete": WorkDeleteParams => WorkDeleteResult;
    /// A project's tasks, or one task, whole for a client to save, a page at a time.
    WorkExport = "_ai.localix/work/export": WorkExportParams => WorkExportResult;
    /// The tasks changed after a cursor that the device may read, or a reset.
    WorkSince = "_ai.localix/work/since": WorkSinceParams => WorkSinceResult;
    /// Sets how many tasks one worker, or the agent, holds in `doing` in a project, once per
    /// operation; answers the project.
    WorkLimit = "_ai.localix/work/limit": WorkLimitParams => WorkLimitResult;
    /// Where using the computer stands; names the client's computer protocol.
    ComputerStatusAsk = "_ai.localix/computer/status": ComputerStatusParams => ComputerStatus;
    /// A permit for one tool call of a running turn to use an app, once the component began it.
    ComputerBegin = "_ai.localix/computer/begin": ComputerBeginParams => ComputerBeginResult;
    /// Stops a permit; answers where using the computer stands after.
    ComputerEnd = "_ai.localix/computer/end": ComputerEndParams => ComputerStatus;
    /// The projects the person opened, the pinned first, then the last opened first.
    ProjectsList = "_ai.localix/projects/list": Bare => ProjectsListResult;
    /// Opens a folder's project: its record made or freshened, held warm for this connection.
    ProjectsOpen = "_ai.localix/projects/open": ProjectsPathParams => ProjectsOpenResult;
    /// This connection holds a project open no more.
    ProjectsClose = "_ai.localix/projects/close": ProjectsPathParams => Bare;
    /// Pins a project or takes its pin away; answers the list after the call.
    ProjectsPin = "_ai.localix/projects/pin": ProjectsPinParams => ProjectsListResult;
    /// Takes a project off the list (its files untouched); answers the list after the call.
    ProjectsForget = "_ai.localix/projects/forget": ProjectsPathParams => ProjectsListResult;
    /// The daemon's facts for the person who manages it: its folders, addresses, program, link.
    DaemonInfo = "_ai.localix/daemon/info": Bare => DaemonInfoResult;
    /// Restarts the daemon in place, once the turns in flight end or their grace has passed.
    DaemonRestart = "_ai.localix/daemon/restart": Bare => Bare;
    /// The last lines of the daemon's own log.
    DaemonLogs = "_ai.localix/daemon/logs": DaemonLogsParams => DaemonLogsResult;
    /// Sends this connection `_ai.localix/daemon/log` as lines are written, or stops it.
    DaemonLogsFollow = "_ai.localix/daemon/logs/follow": DaemonLogsFollowParams => Bare;
    /// This connection serves the machine's browser (only the device `browser`).
    BrowserServe = "_ai.localix/browser/serve": BrowserServeParams => Bare;
    /// One MCP request to the machine's browser (only the device `local`).
    BrowserCall = "_ai.localix/browser/call": BrowserCallParams => BrowserCallResult;
    /// Where the sign-in to the person's Localix Account stands on this machine.
    AuthStatus = "_ai.localix/auth/status": Bare => AuthStatusResult;
    /// Starts a sign-in, or answers the one of that way already waiting.
    AuthBegin = "_ai.localix/auth/begin": AuthBeginParams => AuthBeginResult;
    /// Ends a sign-in attempt unfinished.
    AuthCancel = "_ai.localix/auth/cancel": AuthCancelParams => Bare;
    /// Signs this machine out: the server asked to revoke it, the daemon forgets it either way.
    AuthSignOut = "_ai.localix/auth/signOut": Bare => AuthSignOutResult;
    /// The account's other machines that hold a link now and are devices of its trust log.
    MachinesList = "_ai.localix/machines/list": Bare => MachinesListResult;
    /// Turns this machine's remote access on or off (a client on this machine only).
    RemoteSet = "_ai.localix/remote/set": RemoteSetParams => Bare;
    /// The account's trust log as this machine holds it.
    TrustStateGet = "_ai.localix/trust/state": Bare => TrustState;
    /// The requests to join waiting on this device; listing them shows them to a person.
    TrustRequests = "_ai.localix/trust/requests": Bare => TrustRequestsResult;
    /// Adds the device whose code a person typed.
    TrustApprove = "_ai.localix/trust/approve": TrustApproveParams => TrustApproveResult;
    /// Refuses a request to join.
    TrustDeny = "_ai.localix/trust/deny": TrustDenyParams => Bare;
    /// Removes a device, or an enrolment key not used yet, from the log.
    TrustRemove = "_ai.localix/trust/remove": TrustRemoveParams => TrustState;
    /// Renames a device of the log.
    TrustRename = "_ai.localix/trust/rename": TrustRenameParams => TrustState;
    /// Starts the log, or asks to join it, or joins it with an enrolment key.
    TrustJoin = "_ai.localix/trust/join": TrustJoinParams => TrustState;
    /// Adds an enrolment key a new machine may join with once, unattended.
    TrustEnrollKeyAdd = "_ai.localix/trust/enrollKey": TrustEnrollKeyParams => TrustEnrollKeyResult;
    /// Forgets the log kept here after a conflict or a split, to read it anew.
    TrustReset = "_ai.localix/trust/reset": Bare => TrustState;
    /// The devices with a screen on this machine, as the program that runs them has them now.
    ScreensList = "_ai.localix/screens/list": Bare => Screens;
    /// Starts one; answers once its screen can be opened.
    ScreensStart = "_ai.localix/screens/start": ScreenParams => Bare;
    /// Stops one; answers once it is down.
    ScreensStop = "_ai.localix/screens/stop": ScreenParams => Bare;
    /// Deletes one with all that is in it, stopped first where it runs; answers once it is gone.
    ScreensRemove = "_ai.localix/screens/remove": ScreenParams => Bare;
    /// Downloads the program that runs them into the daemon's folder; answers once it is there.
    ScreensInstall = "_ai.localix/screens/install": Bare => Bare;
    /// Makes a device of a system, named here, and starts it.
    ScreensCreate = "_ai.localix/screens/create": ScreensCreateParams => ScreensCreateResult;
    /// The live screen of one for a client on this machine: an address for one connection.
    ScreensOpen = "_ai.localix/screens/open": ScreenParams => ScreensOpenResult;
}

/// `_ai.localix/access/ask`, the one method the daemon calls on a client (one that manages
/// devices): whether another device may do what its grant says to ask about.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct AccessAsk;

impl Call for AccessAsk {
    const NAME: &'static str = "_ai.localix/access/ask";
    type Params = AccessAskParams;
    type Result = AccessAskResult;
}
