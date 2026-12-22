//! A call that waited, decided again as it goes on (S1): on its device's grant as it is by then,
//! by the same row and the same needs the gate read ([`Access::gate`]), where its session is now.

use localixd_contracts::access::{AskTarget, Decision, DeviceGrant, RefusalReason};
use localixd_contracts::acp::Error;
use localixd_contracts::protocol::{AGENT_ACCESS_V2, MethodAccess, row};

use super::touches::Touched;
use super::{Access, Reach, decision_for, needs_of, refusal};
use crate::World;

impl Access {
    /// Why a device with `grant` (none: let in no more) may not make the call `method`, which
    /// touches `touched`, in the session or the new one at `place`; none when it may. An `ask`
    /// was answered at the gate, so it counts as yes.
    pub(crate) fn refused_now(
        world: &mut World,
        grant: Option<&DeviceGrant>,
        (method, touched): (&'static str, &Touched<'_>),
        place: &AskTarget,
    ) -> Option<Error> {
        let Some(grant) = grant else {
            return Some(refusal(RefusalReason::Revoked, None));
        };
        let Some(MethodAccess::Needs(capability, target)) = row(AGENT_ACCESS_V2, method) else {
            // Only calls the gate decided by a capability wait; another is a bug of ours, refused.
            return Some(
                Error::internal_error().data(format!("no capability is said for {method}")),
            );
        };
        if grant.has_no_role() {
            return Some(refusal(RefusalReason::NoRole, Some(capability)));
        }
        let reach = Reach::of(touched, place.harness.clone()).reading(world.paths);
        let needs = match needs_of(capability, target, &reach, Some(place), None) {
            Ok(needs) => needs,
            Err(error) => return Some(error),
        };
        let lost =
            (needs.iter()).find(|need| decision_for(grant, need, false) == Decision::Deny)?;
        Some(Self::not_granted(
            world,
            &grant.device,
            method,
            lost.capability,
        ))
    }
}
