//! Admission by the trust log (docs/RELAY.md, "Admission by the log"): which links of an account
//! are trusted, the log's tip told to every link after an entry, a removed device's sockets
//! ended, and the requests waiting for a device the log has just trusted, passed to its link.

use crate::relay::{LinkCmd, Relay};
use relay_application::Taken;
use relay_domain::Sub;
use relay_domain::{Change, Close, DeviceId, LogState};
use relay_wire::log_frame;
use std::sync::Arc;
use tokio::sync::mpsc;

/// The state of `account`'s log, or `1013` while the store cannot be read.
pub(crate) async fn state(relay: &Relay, account: &Sub) -> Result<Arc<LogState>, Close> {
    relay
        .trust
        .state(account)
        .await
        .map_err(|_down| Close::Unavailable)
}

/// Whether `account`'s log holds every one of `devices`: `4403` if not, `1013` while the store
/// cannot be read.
pub(crate) async fn admits(
    relay: &Relay,
    account: &Sub,
    devices: &[&DeviceId],
) -> Result<(), Close> {
    let state = state(relay, account).await?;
    if devices.iter().all(|device| state.trusts(device)) {
        Ok(())
    } else {
        Err(Close::Untrusted)
    }
}

/// The links of `account` whose devices the log holds, but `except`'s.
pub(crate) fn trusted_links(
    relay: &Relay,
    state: &LogState,
    account: &Sub,
    except: Option<&DeviceId>,
) -> Vec<mpsc::Sender<LinkCmd>> {
    let links = relay.presence.links_of(account).into_iter();
    links
        .filter(|(device, _)| state.trusts(device) && Some(device) != except)
        .map(|(_, link)| link)
        .collect()
}

/// Sends `frame` on `link`; a full queue drops it, as for every frame presence sends.
pub(crate) fn tell(link: &mpsc::Sender<LinkCmd>, frame: String) {
    let _told = link.try_send(LinkCmd::Text(frame));
}

/// What follows an entry taken into `account`'s log.
pub(crate) fn taken(relay: &Relay, account: &Sub, taken: &Taken) {
    let frame = log_frame(taken.state.seq(), taken.state.head());
    for (_, link) in relay.presence.links_of(account) {
        tell(&link, frame.clone());
    }
    match &taken.change {
        Change::RemovedDevice(id) => relay.fates.remove(account, &id.device()),
        Change::Genesis(id) | Change::Added { device: id, .. } => {
            let device = id.device();
            if let Some(link) = relay.presence.link_of(&device) {
                for request in relay.enrolling.waiting(account, &device) {
                    tell(&link, request);
                }
            }
        }
        Change::RemovedKey(_) | Change::Renamed(_) | Change::KeyAdded(_) => {}
    }
}
