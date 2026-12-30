//! What the daemon sends a client that watches, and the one thing a client tells the daemon with no
//! answer to it ([`VoiceAudioNote`]): each a marker whose [`Notify`] names its params.

use crate::access::AccessChanged;
use crate::ext::account::AuthSnapshot;
use crate::ext::computer::ComputerStatus;
use crate::ext::daemon::DaemonLog;
use crate::ext::files::FilesChanged;
use crate::ext::harnesses::{HarnessesChanged, HarnessesPreparing};
use crate::ext::methods::Shape;
use crate::ext::models::ModelsFavoritesChanged;
use crate::ext::prefs::PrefsChanged;
use crate::ext::projects::ProjectsChanged;
use crate::ext::queue::QueueChanged;
use crate::ext::screens::Screens;
use crate::ext::sessions::{SessionState, SessionTerminal, SessionsChanged, SessionsPending};
use crate::ext::speech::{VoiceSpoke, VoiceSpoken};
use crate::ext::terminal_events::{
    TerminalBell, TerminalClipboard, TerminalFolder, TerminalForegroundChanged, TerminalNotice,
    TerminalStatuses, TerminalStep, TerminalTitle,
};
use crate::ext::terminal_frame::TerminalFrame;
use crate::ext::terminals::{TerminalExited, TerminalSecret};
use crate::ext::trust::{TrustRequestNote, TrustState};
use crate::ext::usage::UsageChanged;
use crate::ext::voice::{VoiceAudio, VoiceEnded, VoiceHeard, VoiceState};
use crate::ext::work::{WorkChanged, WorkDeleted, WorkProjectChanged};
use crate::stream::SessionGap;

/// One notification of ours: its name on the wire and what it carries.
pub trait Notify {
    /// The notification's name, `_ai.localix/...`.
    const NAME: &'static str;
    /// What it carries.
    type Params: Shape;
}

macro_rules! notifications {
    ($($(#[$doc:meta])* $marker:ident = $name:literal: $params:ty;)*) => {
        $(
            $(#[$doc])*
            #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
            pub struct $marker;

            impl Notify for $marker {
                const NAME: &'static str = $name;
                type Params = $params;
            }
        )*

        /// Visits every notification, in the contract's order.
        pub(crate) fn each_notification(visit: &mut impl crate::ext::contract::Visit) {
            $(visit.notification::<$marker>();)*
        }
    };
}

notifications! {
    /// This connection's device was granted something else: the whole new grant.
    AccessChangedNote = "_ai.localix/access/changed": AccessChanged;
    /// This machine's devices or their grants changed: to the connections that manage devices.
    DevicesChangedNote = "_ai.localix/devices/changed": crate::ext::roles::DevicesChanged;
    /// Lines the daemon wrote to its log, to a connection that follows it.
    DaemonLogNote = "_ai.localix/daemon/log": DaemonLog;
    /// Folders under a watched root changed.
    FilesChangedNote = "_ai.localix/files/changed": FilesChanged;
    /// A harness was installed, upgraded, removed or found missing.
    HarnessesChangedNote = "_ai.localix/harnesses/changed": HarnessesChanged;
    /// The daemon makes harnesses ready on its own: every step and where it stands.
    HarnessesPreparingNote = "_ai.localix/harnesses/preparing": HarnessesPreparing;
    /// The starred models changed: the whole list now.
    ModelsFavoritesChangedNote = "_ai.localix/models/favorites_changed": ModelsFavoritesChanged;
    /// A setting changed: every setting now.
    PrefsChangedNote = "_ai.localix/prefs/changed": PrefsChanged;
    /// The projects changed: every project the connection's device may read now.
    ProjectsChangedNote = "_ai.localix/projects/changed": ProjectsChanged;
    /// A session's queue changed: the whole of it now, to every client watching the session.
    QueueChangedNote = "_ai.localix/queue/changed": QueueChanged;
    /// A watcher did not get every update of a session after its cursor.
    SessionGapNote = "_ai.localix/session/gap": SessionGap;
    /// What runs in a session, for a v1 client that advertised `ai.localix/state`.
    SessionStateNote = "_ai.localix/session/state": SessionState;
    /// A command's output, for a v1 client that advertised `ai.localix/terminals`.
    SessionTerminalNote = "_ai.localix/session/terminal": SessionTerminal;
    /// A session this client could list was created, updated or deleted.
    SessionsChangedNote = "_ai.localix/sessions/changed": SessionsChanged;
    /// A harness's sessions were read for the first time.
    SessionsPendingNote = "_ai.localix/sessions/pending": SessionsPending;
    /// A terminal's program rang the bell.
    TerminalsBellNote = "_ai.localix/terminals/bell": TerminalBell;
    /// A terminal's program asked for text on the person's clipboard: to the viewer in focus.
    TerminalsClipboardNote = "_ai.localix/terminals/clipboard": TerminalClipboard;
    /// A terminal's program ended.
    TerminalsExitedNote = "_ai.localix/terminals/exited": TerminalExited;
    /// The folder a terminal's shell says it is in.
    TerminalsFolderNote = "_ai.localix/terminals/folder": TerminalFolder;
    /// Another process came to the front of a terminal.
    TerminalsForegroundNote = "_ai.localix/terminals/foreground": TerminalForegroundChanged;
    /// What a terminal shows: its whole screen, or the rows that changed.
    TerminalsFrameNote = "_ai.localix/terminals/frame": TerminalFrame;
    /// A terminal's program asked the person be told something.
    TerminalsNoticeNote = "_ai.localix/terminals/notice": TerminalNotice;
    /// Whether the program in front of a terminal reads a line it does not show.
    TerminalsSecretNote = "_ai.localix/terminals/secret": TerminalSecret;
    /// What a terminal's program says it is doing: every record now.
    TerminalsStatusNote = "_ai.localix/terminals/status": TerminalStatuses;
    /// A terminal's shell reported a step of a command.
    TerminalsStepNote = "_ai.localix/terminals/step": TerminalStep;
    /// A terminal's program set its title.
    TerminalsTitleNote = "_ai.localix/terminals/title": TerminalTitle;
    /// A harness's usage reads differently now.
    UsageChangedNote = "_ai.localix/usage/changed": UsageChanged;
    /// A task was made or changed: the task now, to every client whose device may read it.
    WorkChangedNote = "_ai.localix/work/changed": WorkChanged;
    /// A task was deleted; only to clients whose device may read its project.
    WorkDeletedNote = "_ai.localix/work/deleted": WorkDeleted;
    /// A project's limit changed; only to clients whose device may read it.
    WorkProjectChangedNote = "_ai.localix/work/projectChanged": WorkProjectChanged;
    /// Where using the computer stands changed; only to clients that named the computer protocol.
    ComputerChangedNote = "_ai.localix/computer/changed": ComputerStatus;
    /// The sign-in to the person's Localix Account changed: where it stands now, whole.
    AuthChangedNote = "_ai.localix/auth/changed": AuthSnapshot;
    /// A client started or stopped one of the machine's devices: all of them now.
    ScreensChangedNote = "_ai.localix/screens/changed": Screens;
    /// A step of an enrolment into the account's trust log, on either side.
    TrustRequestNoteOf = "_ai.localix/trust/request": TrustRequestNote;
    /// The account's trust log changed here: all of it now.
    TrustChangedNote = "_ai.localix/trust/changed": TrustState;
    /// Speaking on this machine changed: all of it now, to every client that read it.
    VoiceChangedNote = "_ai.localix/voice/changed": VoiceState;
    /// The words of a voice so far, to its own connection alone.
    VoiceHeardNote = "_ai.localix/voice/heard": VoiceHeard;
    /// A voice ended by itself, to its own connection alone.
    VoiceEndedNote = "_ai.localix/voice/ended": VoiceEnded;
    /// The next sound of a text this connection asked to be said.
    VoiceSpokeNote = "_ai.localix/voice/spoke": VoiceSpoke;
    /// That text is over.
    VoiceSpokenNote = "_ai.localix/voice/spoken": VoiceSpoken;
}

/// The next of a voice's sound, which the client that records it sends the daemon.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct VoiceAudioNote;

impl Notify for VoiceAudioNote {
    const NAME: &'static str = "_ai.localix/voice/audio";
    type Params = VoiceAudio;
}
