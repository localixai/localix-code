//! What the daemon tells of a session's terminal, taken in as it comes (the session's
//! `daemon::client::Listener`): each frame, the program's end, and what else its program or its
//! shell said (`daemon::Told`): its title and folder, the process in front of it, the shell's
//! steps, a note for the person, its status, the bell, a copy, a line it reads unshown. Each
//! wakes whoever waits, and what a hearer was set for is told outside the lock.

use std::path::PathBuf;
use std::sync::Arc;

use super::super::daemon::client::Listener;
use super::super::daemon::wire::{
    TerminalsExitedNotification, TerminalsFrameNotification, status_of,
};
use super::super::daemon::{Front, Step, Told};
use super::{Session, Shared};

/// Hears the program in front, by its name.
type Fronted = dyn Fn(Option<&str>) + Send + Sync;
/// Hears the title the program set.
type Titled = dyn Fn(&str) + Send + Sync;

/// What the daemon told of the program, as last told.
#[derive(Default)]
pub(super) struct Heard {
    /// The title its program set, while it set one.
    pub(super) title: Option<String>,
    on_title: Option<Arc<Titled>>,
    /// The folder its shell says it is in (OSC 7).
    pub(super) folder: Option<PathBuf>,
    /// The process in front, and the first one told: the terminal's own program, its shell.
    pub(super) front: Option<Front>,
    pub(super) root: Option<u32>,
    on_front: Option<Arc<Fronted>>,
    /// The program reads a line it does not show (a password).
    pub(super) secret: bool,
    /// The bell rang, and a copy came for the clipboard, since the view last asked.
    pub(super) rang: bool,
    pub(super) copied: Option<String>,
}

impl Heard {
    /// The name of the program in front, as its arguments say it.
    fn front_name(&self) -> Option<String> {
        (self.front.as_ref()).and_then(|front| super::super::front::named(&front.argv))
    }
}

impl Listener for Shared {
    fn frame(&self, frame: &TerminalsFrameNotification) {
        {
            let mut state = self.lock();
            state.screen.take(frame);
            state.version += 1;
            state.viewed.frame_came();
        }
        match &frame.ended {
            Some(ended) => self.end(status_of(ended.code.as_ref(), ended.signal.as_ref())),
            None => self.changed(),
        }
    }

    fn exited(&self, exited: &TerminalsExitedNotification) {
        self.end(status_of(exited.code.as_ref(), exited.signal.as_ref()));
    }

    fn told(&self, told: &Told) {
        match told {
            Told::Title(title) => self.titled(title),
            Told::Folder(folder) => {
                self.lock().heard.folder.clone_from(folder);
                self.fronted();
            }
            Told::Foreground(front) => {
                {
                    let mut state = self.lock();
                    state.heard.root.get_or_insert(front.pid);
                    state.heard.front = Some(front.clone());
                }
                self.fronted();
            }
            Told::Step(step) => {
                self.lock().shell.step(*step);
                self.wake.notify_all();
                if matches!(step, Step::Ended(_)) {
                    super::told::commanded(self);
                }
            }
            Told::Status(set) => {
                let set = set.iter().map(super::status::of).collect();
                if self.lock().records.take(set) {
                    super::status::statused(self);
                }
            }
            Told::Notice { title, body } => super::told::noticed(self, title.as_deref(), body),
            Told::Bell => {
                self.lock().heard.rang = true;
                self.changed();
            }
            Told::Clipboard(text) => {
                self.lock().heard.copied = Some(text.clone());
                self.changed();
            }
            Told::Secret(reading) => {
                self.lock().heard.secret = *reading;
                self.wake.notify_all();
            }
        }
    }

    fn lost(&self, why: &str) {
        log::warn!("a terminal of localixd's is lost: {why}");
        self.end(None);
    }
}

impl Shared {
    /// The program set `title`: told to whoever hears it, when it is one.
    fn titled(&self, title: &str) {
        let heard = {
            let mut state = self.lock();
            let title = Some(title.to_string()).filter(|title| !title.is_empty());
            if state.heard.title == title {
                return;
            }
            state.heard.title.clone_from(&title);
            title.zip(state.heard.on_title.clone())
        };
        if let Some((title, heard)) = heard {
            heard(&title);
        }
    }

    /// Another program came in front, or the folder changed: told to whoever hears it, by the
    /// name of the program in front.
    fn fronted(&self) {
        let heard = {
            let state = self.lock();
            (state.heard.on_front.clone()).map(|heard| (heard, state.heard.front_name()))
        };
        if let Some((heard, name)) = heard {
            heard(name.as_deref());
        }
    }
}

impl Session {
    /// `heard` with the name of the program in front each time it changes, or the folder does,
    /// and once now.
    pub fn on_front(&self, heard: impl Fn(Option<&str>) + Send + Sync + 'static) {
        let heard: Arc<Fronted> = Arc::new(heard);
        let name = {
            let mut state = self.shared.lock();
            state.heard.on_front = Some(Arc::clone(&heard));
            state.heard.front_name()
        };
        heard(name.as_deref());
    }

    /// `heard` with each title the program sets, and the one it set already, if any.
    pub fn on_title(&self, heard: impl Fn(&str) + Send + Sync + 'static) {
        let heard: Arc<Titled> = Arc::new(heard);
        let now = {
            let mut state = self.shared.lock();
            state.heard.on_title = Some(Arc::clone(&heard));
            state.heard.title.clone()
        };
        if let Some(title) = now {
            heard(&title);
        }
    }
}
