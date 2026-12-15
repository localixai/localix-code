//! An enrolment as two state machines, one per side (`docs/trust.md`, "Enrolment"): the
//! [`Newcomer`] that asks to join and the [`Approver`], a device of the log, that a person
//! approves it on by typing the code the newcomer shows. Both are sans-IO: the shell feeds them
//! the frames heard, the person's answers and the clock ([`Now`]), and carries out what they say
//! ([`Out`]); each names its next due moment, which the shell arms one timer for (E5).

mod approver;
mod newcomer;

use std::time::Duration;

pub use approver::Approver;
use localixd_contracts::time::Now;
pub use newcomer::Newcomer;

use crate::frames::{Frame, Reason};
use crate::ids::KeyId;
use crate::record::DeviceRecord;
use crate::sas::Code;

/// The longest a whole enrolment takes, from the request to the device added.
pub const WHOLE: Duration = Duration::from_mins(5);

/// The longest one side waits for the other's automatic answer: the reveal after the approver's
/// key, the entry after `done`.
pub const STEP: Duration = Duration::from_secs(60);

/// What a side asks the shell to do.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Out {
    /// Send this frame on the link.
    Send(Frame),
    /// Show this code to the person (the newcomer's screen) or keep it for the check (the
    /// approver's).
    Show(Code),
    /// Post this device's `add_device` entry, signed by the approving device; then
    /// [`Approver::posted`].
    Post(DeviceRecord),
    /// The newcomer is in the log.
    Joined,
    /// The log holds a device with this device's name and other keys: a loud warning.
    Impostor(KeyId),
    /// The enrolment is over, unfinished.
    Ended(Reason),
}

/// The two deadlines a side holds: the whole enrolment's, and the current step's if one runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Deadlines {
    whole: Now,
    step: Option<Now>,
}

impl Deadlines {
    fn new(now: Now) -> Self {
        Self {
            whole: now.after(WHOLE),
            step: None,
        }
    }

    fn step_from(&mut self, now: Now) {
        self.step = Some(now.after(STEP));
    }

    fn next(&self) -> Now {
        self.step.map_or(self.whole, |step| step.min(self.whole))
    }

    fn passed(&self, now: Now) -> bool {
        now >= self.next()
    }
}
