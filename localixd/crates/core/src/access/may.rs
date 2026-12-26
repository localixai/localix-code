//! What a device may do, for the families that decide it themselves over many things at once: a
//! list's rows, a watch's hearers, a terminal reached again.

use localixd_contracts::access::{AskTarget, Capability, Decision, DeviceGrant};
use localixd_contracts::ext::terminals::TerminalSource;
use localixd_contracts::ids::{DeviceId, HarnessId, SessionId};

use super::{Need, allows};
use crate::{ConnId, World};

/// Whether the connection's device may read `root`'s files now.
pub(crate) fn may_read(world: &World, conn: ConnId, root: &str) -> bool {
    let Some(peer) = world.peers().get(conn) else {
        return false;
    };
    allows(peer.grant(), Capability::FilesRead, Some(root), None)
}

/// Whether a device may list a session in this folder and harness.
pub(crate) fn may_list(grant: &DeviceGrant, folder: Option<&str>, harness: &HarnessId) -> bool {
    if grant.decisions.of(Capability::SessionsRead) == Decision::Deny {
        return false;
    }
    if grant.folders.is_none() && grant.harnesses.is_none() {
        return true;
    }
    let target = AskTarget {
        folder: folder.map(str::to_owned),
        harness: Some(harness.clone()),
    };
    grant.decide(Capability::SessionsRead, &target) != Decision::Deny
}

/// Whether `session` is an application's own dialog (`ai.localix/kind` `aside`), which this machine's
/// programs alone may know of, and the connection's device is another: whatever it asks of it, there
/// is no such session.
pub(crate) fn hidden(world: &World, conn: ConnId, session: &SessionId) -> bool {
    let peer = world.peers().get(conn);
    let here = peer.is_some_and(|peer| peer.grant().device == DeviceId::local());
    !here && world.asides.contains(session)
}

/// What opening a terminal of `source` in `folder` needs, and what reaching it later needs of any
/// device, the one that opened it passing on an `ask` too (`Terminal::reachable`): `harness` (the access row's, `sessions.start`) for a harness's
/// command in the folder, `agents.login` for a sign-in, `terminals.shell` for a shell in the
/// folder.
#[must_use]
pub fn need_of(harness: Capability, source: &TerminalSource, folder: Option<String>) -> Need {
    let (capability, folder, harness_id) = match source {
        TerminalSource::Harness { harness_id } => (harness, folder, Some(harness_id.clone())),
        TerminalSource::SignIn { harness_id, .. } => {
            (Capability::AgentsLogin, None, Some(harness_id.clone()))
        }
        TerminalSource::Shell { .. } => (Capability::TerminalsShell, folder, None),
    };
    Need {
        capability,
        target: AskTarget {
            folder,
            harness: harness_id,
        },
    }
}
