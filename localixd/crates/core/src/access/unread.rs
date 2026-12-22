//! The folder a call names, before and once its real path is read, and what is refused before
//! that. The real path decides (S2), and the call then works in that folder (`Touches::decided`).
//!
//! The read is an act of this machine's: on Windows a folder on a share (`\\server\share`) is asked
//! of the machine that holds it. So a device that may not make the call in any folder is refused
//! first (S1), and one limited to folders none of which is on a share is refused that share
//! without a word to its server.

use localixd_contracts::access::{AskTarget, Capability, Decision, DeviceGrant};
use localixd_contracts::protocol::Target;

use super::Reach;

impl Reach {
    /// The folder `target` decides on, while its real path is not known yet: a relative one is
    /// never read (the gate refuses it as written).
    pub(super) fn unread(&self, target: Target) -> Option<&str> {
        self.folder(target)
            .filter(|folder| !self.real && self.paths.is_absolute(folder))
    }

    /// The folder `target` was decided on, once its real path is read.
    pub(super) fn decided(&self, target: Target) -> Option<&str> {
        self.folder(target).filter(|_| self.real)
    }

    fn folder(&self, target: Target) -> Option<&str> {
        match target {
            Target::New | Target::Open | Target::Terminal => self.cwd.as_deref(),
            Target::Root => self.root.as_deref(),
            Target::Nothing | Target::Session | Target::Option | Target::Harness => None,
        }
    }

    /// Takes the folder's real path as the machine read it; none (nothing there, not a folder)
    /// keeps the folder as written, which the session's own read then refuses.
    pub(super) fn read_as(&mut self, target: Target, real: Option<String>) {
        self.real = true;
        let Some(real) = real else { return };
        match target {
            Target::New | Target::Open | Target::Terminal => self.cwd = Some(real),
            Target::Root => self.root = Some(real),
            Target::Nothing | Target::Session | Target::Option | Target::Harness => {}
        }
    }
}

/// The capability `grant` is refused the call for, whatever the real path of the `folder` it names
/// is; none when the folder must be read to decide.
pub(super) fn refused(
    grant: &DeviceGrant,
    (capability, target): (Capability, Target),
    reach: &Reach,
    folder: &str,
) -> Option<Capability> {
    // What a terminal opened runs decides the capability, not its method's row.
    let needed = match (&reach.terminal, target) {
        (Some(source), Target::Terminal) => {
            crate::terminals::need_of(capability, source, None).capability
        }
        _ => capability,
    };
    let anywhere = grant.decide(needed, &AskTarget::default());
    if anywhere == Decision::Deny {
        return Some(needed);
    }
    let share = reach.paths.share(folder)?;
    let folders = grant.folders.as_ref()?;
    let on_it = (folders.iter()).any(|granted| reach.paths.within(granted, &share));
    (!on_it).then_some(needed)
}
