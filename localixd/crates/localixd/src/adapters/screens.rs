//! The machine's devices with a screen (`_ai.localix/screens/*`, `docs/protocol.md`): the keeper
//! that carries out each [`Effect::Screens`](localixd_core::Effect::Screens) on a task of its own
//! and mails the answer back as [`Input::Screens`]. What runs the devices is another program,
//! `twin` ([`Twin`]); a screen seen on this machine goes through a loopback port opened for that
//! one view ([`Door`]), and one seen from elsewhere through a stream's `screen` channel
//! (`crate::link`), both the bytes of the same `twin view`, unread.

use localixd_contracts::access::{Capability, DeviceGrant};
use localixd_contracts::frame::AskId;
use localixd_contracts::ids::DeviceId;
use localixd_core::{Input, Level, Log, ScreensAnswer, ScreensAsk};
use tokio::task::{AbortHandle, JoinSet};

use super::Mailbox;
use crate::log::Logger;
use crate::progress::Progress;
use crate::shell::Mail;
use crate::twin::{Door, Twin};

/// What a call is told when no keeper runs (`acp --embedded`).
const NO_SCREENS: &str = "this daemon runs no devices: run localixd serve";

/// What the adapters carry the screens calls with: the mailbox the answers go to, the log, the
/// program once `serve` gives it (none for `acp --embedded`), and the views open on this machine.
#[derive(Debug)]
pub(super) struct ScreensLink {
    mailbox: Mailbox,
    log: Logger,
    twin: Option<Twin>,
    views: Vec<AbortHandle>,
}

impl ScreensLink {
    /// No program yet.
    pub(super) const fn new(mailbox: Mailbox, log: Logger) -> Self {
        Self {
            mailbox,
            log,
            twin: None,
            views: Vec::new(),
        }
    }

    /// Carries the calls out with `twin` from now on.
    pub(super) fn serve(&mut self, twin: Twin) {
        self.twin = Some(twin);
    }

    /// Carries out one call on a task of `tasks`. A view's task lives as long as the view.
    pub(super) fn call(&mut self, tasks: &mut JoinSet<()>, ask: AskId, call: ScreensAsk) {
        let (mailbox, twin, log) = (self.mailbox.clone(), self.twin.clone(), self.log);
        let views = matches!(call, ScreensAsk::Open(_));
        let task = tasks.spawn(async move {
            let Some(twin) = twin else {
                let none = ScreensAnswer::Failed(NO_SCREENS.to_owned());
                return answer(&mailbox, ask, none).await;
            };
            let done = match call {
                ScreensAsk::List => twin.list().await,
                ScreensAsk::Start(id) => twin.start(&id).await,
                ScreensAsk::Stop(id) => twin.stop(&id).await,
                ScreensAsk::Remove(id) => twin.remove(&id).await,
                ScreensAsk::Install => install(&mailbox, &twin).await,
                ScreensAsk::Create(os) => twin.create(os).await,
                ScreensAsk::Open(id) => match Door::open().await {
                    Ok(door) => {
                        answer(&mailbox, ask, ScreensAnswer::Opened(door.url())).await;
                        if let Some(why) = door.serve(&twin, &id).await {
                            let said = Log::new(Level::Warn, "screen.not_shown");
                            log.write(&said.with("device", id.as_str()).with("reason", why));
                        }
                        return;
                    }
                    Err(why) => ScreensAnswer::Failed(why),
                },
            };
            answer(&mailbox, ask, done).await;
        });
        if views {
            self.views.retain(|view| !view.is_finished());
            self.views.push(task);
        }
    }

    /// Grants changed: a view on this machine is held to what its device may do now, as an open
    /// terminal is (S1).
    pub(super) fn regranted(&mut self, grants: &[DeviceGrant]) {
        let local = grants
            .iter()
            .find(|grant| grant.device == DeviceId::local());
        if !local.is_some_and(may_see) {
            for view in self.views.drain(..) {
                view.abort();
            }
        }
    }
}

/// Whether `grant` lets its device see and touch the machine's devices: it may run a shell here,
/// and from that shell it could run their program itself.
fn may_see(grant: &DeviceGrant) -> bool {
    localixd_core::access::allows(grant, Capability::TerminalsShell, None, None)
}

/// The program downloaded, its bytes told as they come.
async fn install(mailbox: &Mailbox, twin: &Twin) -> ScreensAnswer {
    let progress = Progress::none();
    let mut counting = progress.counting();
    let mut work = std::pin::pin!(twin.install(&progress));
    loop {
        let (received, size) = tokio::select! {
            biased;
            done = &mut work => return done,
            bytes = counting.news() => bytes,
        };
        let input = Input::ScreensComing(received, size);
        drop(mailbox.send(Mail::Input(input)).await);
    }
}

async fn answer(mailbox: &Mailbox, ask: AskId, answer: ScreensAnswer) {
    let input = Input::Screens(ask, answer);
    drop(mailbox.send(Mail::Input(input)).await);
}
