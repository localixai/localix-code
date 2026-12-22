//! The link itself as a machine: dialled at the start and again after every drop on the backoff,
//! each dial given up after the dial timeout, an open link watched until it ends or is silent too
//! long. The relay's close codes are read here (`docs/link.md`, "Closes"): a restart (1012) is
//! dialled again when the relay said, a newer link of this device (4409) is left to it, a refused
//! token (a 401, a 4401) is never dialled again: a fresh one is asked for and waited for. Client
//! streams and the spare are in `streams.rs`; they outlive a drop of the link.

use std::collections::BTreeMap;

use std::time::Duration;

use localixd_contracts::relay::close;
use localixd_contracts::time::Now;

use crate::backoff::{Backoff, millis};
use crate::frames::{Said, said};
use crate::io::{Control, DialFailure, DialId, Effect, Input, Report, Settings};
use crate::streams::{Spare, Stream};

/// A 426 is the relay speaking another protocol than this daemon: waiting alone does not mend
/// it, so it says to update, once.
pub const PROTOCOL_REFUSED: &str = "the relay speaks another protocol (426): update localixd";

/// Why the relay restarting took the link down.
pub const RESTARTING: &str = "the relay restarts";

/// Why a dial that did not answer in time was given up.
pub const NO_ANSWER: &str = "no answer in time";

/// Where the link's own socket is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Line {
    /// Not started.
    Idle,
    /// Down, dialled again at `at`.
    Waiting { at: Now },
    /// A dial out, given up at `give_up`.
    Dialling { dial: DialId, give_up: Now },
    /// Open and watched; dropped at `silent_at` unless something is heard first.
    Up { dial: DialId, silent_at: Now },
    /// A newer link of this device took the relay: not dialled again.
    Replaced,
    /// The relay refused the token: dialled again only with a fresh one (`Input::Token`).
    Refused,
    /// Stopped for good.
    Stopped,
}

/// The link to the relay: feed it inputs with their moments, do the effects it names, and
/// call [`Link::on`] with [`Input::Due`] at [`Link::next_due`].
#[derive(Debug)]
pub struct Link {
    pub(crate) settings: Settings,
    line: Line,
    dials: u64,
    backoff: Backoff,
    /// A refused protocol was said since the last up: said once, not every redial.
    refused_said: bool,
    /// When the relay said it restarts, how long it asked to wait before dialling again.
    restart_in: Option<Duration>,
    /// Whether a fresh token was asked for since the link was last up: a fresh token refused as
    /// well is not asked for again, the next comes with the account's own refresh.
    renewed: bool,
    pub(crate) keys: u64,
    pub(crate) streams: BTreeMap<crate::io::StreamKey, Stream>,
    pub(crate) spare: Spare,
}

/// Why a dial of the link failed, for the log.
fn control_failure(failure: DialFailure) -> String {
    match failure {
        DialFailure::Status(401) => "the relay refused the account's token (401)".to_owned(),
        DialFailure::Status(426) => PROTOCOL_REFUSED.to_owned(),
        DialFailure::Status(status) => format!("the relay answered {status}"),
        DialFailure::Said(said) => said,
    }
}

/// Why the relay's close took the link down, for the log.
fn closed_reason(code: u16) -> String {
    match code {
        close::PROOF => {
            "the relay refused this device's proof, or the account's trust log does not hold it \
             (4403)"
                .to_owned()
        }
        close::TOKEN => "the relay refused the account's token: it ran out (4401)".to_owned(),
        close::REMOVED => "this device was removed from the account's trust log (4410)".to_owned(),
        close::STORE_DOWN => "the relay's store is down (1013)".to_owned(),
        close::LIMITED => {
            "the account has more machines linked than the relay takes (4429)".to_owned()
        }
        code => format!("closed ({code})"),
    }
}

impl Link {
    /// A link not dialled yet: [`Link::start`] dials it.
    #[must_use]
    pub fn new(settings: Settings) -> Self {
        let backoff = Backoff::new(settings.retry_first, settings.retry_max, settings.seed);
        Self {
            settings,
            line: Line::Idle,
            dials: 0,
            backoff,
            refused_said: false,
            restart_in: None,
            renewed: false,
            keys: 0,
            streams: BTreeMap::new(),
            spare: Spare::default(),
        }
    }

    /// The first dial, now; nothing once started or stopped.
    pub fn start(&mut self, now: Now, out: &mut Vec<Effect>) {
        if self.line == Line::Idle {
            self.dial(now, out);
        }
    }

    /// One input at `now`; what it asks for is appended to `out`, in order.
    pub fn on(&mut self, now: Now, input: Input, out: &mut Vec<Effect>) {
        if self.line == Line::Stopped {
            return;
        }
        match input {
            Input::Control(dial, event) => self.on_control(now, dial, event, out),
            Input::Stream(key, event) => self.on_stream(now, key, event, out),
            Input::Due => self.on_due(now, out),
            Input::Token => {
                if self.line == Line::Refused {
                    self.dial(now, out);
                }
            }
            Input::Stop => self.stop(out),
        }
    }

    /// The next moment the machine must be told [`Input::Due`]: a redial, a dial given up, the
    /// silence passed; `None` when nothing waits. One moment, never a period (E5).
    #[must_use]
    pub fn next_due(&self) -> Option<Now> {
        let line = match self.line {
            Line::Waiting { at } => Some(at),
            Line::Dialling { give_up, .. } => Some(give_up),
            Line::Up { silent_at, .. } => Some(silent_at),
            Line::Idle | Line::Replaced | Line::Refused | Line::Stopped => None,
        };
        line.into_iter().chain(self.stream_deadlines()).min()
    }

    /// Whether the link's own socket is open now: true from the [`Report::Up`] to the next
    /// [`Report::Down`] or stop.
    #[must_use]
    pub fn is_up(&self) -> bool {
        matches!(self.line, Line::Up { .. })
    }

    /// The dial whose socket is open now, the one a text frame of the daemon is said on.
    #[must_use]
    pub const fn up_dial(&self) -> Option<DialId> {
        match self.line {
            Line::Up { dial, .. } => Some(dial),
            Line::Idle
            | Line::Waiting { .. }
            | Line::Dialling { .. }
            | Line::Replaced
            | Line::Refused
            | Line::Stopped => None,
        }
    }

    /// Whether the link stopped: every later input is ignored.
    #[must_use]
    pub fn is_stopped(&self) -> bool {
        self.line == Line::Stopped
    }

    /// Whether the relay refused the token and the link waits for a fresh one
    /// ([`Input::Token`](crate::Input::Token)) before it dials again.
    #[must_use]
    pub fn waits_for_token(&self) -> bool {
        self.line == Line::Refused
    }

    /// Whether a newer link of this device took the relay: this one is not dialled again.
    #[must_use]
    pub fn is_replaced(&self) -> bool {
        self.line == Line::Replaced
    }

    fn dial(&mut self, now: Now, out: &mut Vec<Effect>) {
        self.dials += 1;
        let dial = DialId(self.dials);
        self.line = Line::Dialling {
            dial,
            give_up: now.after(self.settings.dial_timeout),
        };
        out.push(Effect::DialControl {
            dial,
            url: self.settings.relay.link(),
        });
    }

    fn on_control(&mut self, now: Now, dial: DialId, event: Control, out: &mut Vec<Effect>) {
        match self.line {
            Line::Dialling { dial: current, .. } if current == dial => match event {
                Control::Opened => self.hold(now, dial, out),
                Control::Failed(DialFailure::Status(401)) => {
                    self.refused(control_failure(DialFailure::Status(401)), out);
                }
                Control::Failed(failure) => self.again(now, control_failure(failure), out),
                Control::Closed(code) => self.closed(now, code, out),
                Control::Ended(reason) => self.again(now, reason, out),
                Control::Text(_) | Control::Heard => {}
            },
            Line::Up { dial: current, .. } if current == dial => match event {
                Control::Text(text) => {
                    self.heard(now);
                    self.told(now, &text, out);
                }
                Control::Heard => self.heard(now),
                Control::Closed(code) => self.closed(now, code, out),
                Control::Ended(reason) => self.again(now, reason, out),
                Control::Failed(_) => {
                    out.push(Effect::DropControl(dial));
                    self.again(now, "the socket failed".to_owned(), out);
                }
                Control::Opened => {}
            },
            Line::Idle
            | Line::Waiting { .. }
            | Line::Dialling { .. }
            | Line::Up { .. }
            | Line::Replaced
            | Line::Refused
            | Line::Stopped => {}
        }
    }

    /// What the relay said on the open link.
    fn told(&mut self, now: Now, text: &str, out: &mut Vec<Effect>) {
        match said(text) {
            Said::Open(id) => self.open_stream(now, &id, out),
            // The relay's spread, never longer than the longest backoff wait.
            Said::Restarting { in_ms } => {
                let wait = Duration::from_millis(in_ms).min(self.settings.retry_max);
                self.restart_in = Some(wait);
            }
            Said::Throttled { retry_after_ms } => out.push(Effect::Report(Report::Throttled {
                retry_after: Duration::from_millis(retry_after_ms),
            })),
            Said::Other => {}
        }
    }

    /// The relay closed the link with `code`.
    fn closed(&mut self, now: Now, code: u16, out: &mut Vec<Effect>) {
        match code {
            close::REPLACED => {
                self.drop_spare(out);
                self.line = Line::Replaced;
                out.push(Effect::Report(Report::Replaced));
            }
            close::RESTARTING => {
                // Not a failure: the wait is the relay's spread, or the first one jittered.
                self.backoff.reset();
                let delay = self.restart_in.take();
                let delay = delay.unwrap_or_else(|| self.backoff.next_delay());
                self.down(now, RESTARTING.to_owned(), delay, out);
            }
            close::TOKEN => self.refused(closed_reason(code), out),
            code => self.again(now, closed_reason(code), out),
        }
    }

    /// The relay refused the token: the spare closed, nothing dialled until a fresh token comes,
    /// a fresh one asked for once since the last up (E5: the wait is for an event, not a period).
    fn refused(&mut self, reason: String, out: &mut Vec<Effect>) {
        self.drop_spare(out);
        self.restart_in = None;
        self.line = Line::Refused;
        out.push(Effect::Report(Report::TokenRefused { reason }));
        if !std::mem::replace(&mut self.renewed, true) {
            out.push(Effect::RenewToken);
        }
    }

    /// The dial opened: watched from now on, `Up` said last, then the spare wanted.
    fn hold(&mut self, now: Now, dial: DialId, out: &mut Vec<Effect>) {
        self.line = Line::Up {
            dial,
            silent_at: now.after(self.settings.silence),
        };
        self.backoff.reset();
        self.refused_said = false;
        self.renewed = false;
        out.push(Effect::Report(Report::Up));
        if self.settings.spare && self.spare == Spare::Off {
            self.spare = Spare::Wanted;
            self.fill_spare(now, out);
        }
    }

    /// Something was heard on the open link: the silence deadline moves to `silence` from now.
    fn heard(&mut self, now: Now) {
        if let Line::Up { silent_at, .. } = &mut self.line {
            *silent_at = now.after(self.settings.silence);
        }
    }

    /// The link is down: dialled again on the backoff.
    fn again(&mut self, now: Now, reason: String, out: &mut Vec<Effect>) {
        let delay = self.backoff.next_delay();
        self.down(now, reason, delay, out);
    }

    /// The link is down: the unused spare closed, the redial armed after `delay`, then the drop
    /// said (a refused protocol once until the next up).
    fn down(&mut self, now: Now, reason: String, delay: Duration, out: &mut Vec<Effect>) {
        self.drop_spare(out);
        self.restart_in = None;
        self.line = Line::Waiting {
            at: now.after(delay),
        };
        let refused = reason == PROTOCOL_REFUSED;
        if !refused || !self.refused_said {
            out.push(Effect::Report(Report::Down {
                reason,
                retry_in: delay,
            }));
        }
        self.refused_said = refused;
    }

    fn on_due(&mut self, now: Now, out: &mut Vec<Effect>) {
        match self.line {
            Line::Waiting { at } if at <= now => self.dial(now, out),
            Line::Dialling { dial, give_up } if give_up <= now => {
                out.push(Effect::DropControl(dial));
                self.again(now, NO_ANSWER.to_owned(), out);
            }
            Line::Up { dial, silent_at } if silent_at <= now => {
                out.push(Effect::DropControl(dial));
                let silence = millis(self.settings.silence);
                self.again(now, format!("nothing heard for {silence} ms"), out);
            }
            Line::Idle
            | Line::Waiting { .. }
            | Line::Dialling { .. }
            | Line::Up { .. }
            | Line::Replaced
            | Line::Refused
            | Line::Stopped => {}
        }
        self.give_up_streams(now, out);
    }

    /// No more dials: the unused spare, the link's socket and every stream still known closed.
    fn stop(&mut self, out: &mut Vec<Effect>) {
        self.drop_spare(out);
        match self.line {
            Line::Dialling { dial, .. } | Line::Up { dial, .. } => {
                out.push(Effect::DropControl(dial));
            }
            Line::Idle | Line::Waiting { .. } | Line::Replaced | Line::Refused | Line::Stopped => {}
        }
        self.line = Line::Stopped;
        self.close_streams(out);
    }
}
