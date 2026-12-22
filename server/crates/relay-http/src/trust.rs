//! Admission by the trust log (docs/RELAY.md, "Admission by the log"): which links of an account
//! are trusted, the log's tip told to every link after an entry, a removed device's sockets
//! ended, and the requests waiting for a device the log has just trusted, passed to its link. An
//! entry whose write was in doubt has the same follow as soon as the log is read again, or, when it
//! came to the log only after that, once an entry posted loses to it (`settled`).
//! And admission by the account ("Admission by the account"): a machine whose hello says
//! `account` is reached by every client of its account, the log asked nothing; away, its row in
//! the account's computers says how it admits.

use crate::relay::{LinkCmd, Relay};
use relay_application::Taken;
use relay_domain::Sub;
use relay_domain::{Admission, Change, Close, DeviceId, LogState};
use relay_wire::log_frame;
use std::sync::Arc;
use tokio::sync::mpsc;

/// The state of `account`'s log, or `1013` while the store cannot be read.
pub(crate) async fn state(relay: &Relay, account: &Sub) -> Result<Arc<LogState>, Close> {
    let state = relay.trust.state(account).await;
    settled(relay, account).await;
    state.map_err(|_down| Close::Unavailable)
}

/// What follows a write to `account`'s log that was in doubt, or the entries a lost write missed,
/// once a state read since says what came of them: the tip to every link, and each device removed
/// ended as `taken` ends one.
pub(crate) async fn settled(relay: &Relay, account: &Sub) {
    let Some((state, gone)) = relay.trust.settled(account) else {
        return;
    };
    tell_tip(relay, account, &state);
    for device in &gone {
        relay.fates.remove(account, device);
    }
    for device in &gone {
        crate::enroll_tell::approver_gone(relay, account, device).await;
    }
}

/// Sends every link of `account` the tip of `state`.
fn tell_tip(relay: &Relay, account: &Sub, state: &LogState) {
    let frame = log_frame(state.seq(), state.head());
    for (_, link) in relay.presence.links_of(account) {
        tell(&link, frame.clone());
    }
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

/// Whether `machine` of `account` admits a stream from `client` (none for a page's ticket, which
/// names the machine alone): a machine in `account` admission lets every client of its account
/// in; otherwise the log must hold the client and the machine. On its link the machine's hello
/// says; away, its row does, so a machine of the account away is told `4404` rather than `4403`.
///
/// # Errors
/// `4403` when neither lets the stream in, `1013` while the store cannot be read.
pub(crate) async fn reaches(
    relay: &Relay,
    account: &Sub,
    machine: &DeviceId,
    client: Option<&DeviceId>,
) -> Result<(), Close> {
    let on_link = relay.presence.admission_of(account, machine);
    if on_link == Some(Admission::Account) {
        return Ok(());
    }
    let ends: Vec<&DeviceId> = client.into_iter().chain([machine]).collect();
    let admitted = admits(relay, account, &ends).await;
    if on_link.is_some() || admitted != Err(Close::Untrusted) {
        return admitted;
    }
    match relay.computers.admission_of(account, machine).await {
        Ok(Some(Admission::Account)) => Ok(()),
        Ok(Some(Admission::Log) | None) => Err(Close::Untrusted),
        Err(_down) => Err(Close::Unavailable),
    }
}

/// Whether `device`, a machine dialling a stream or a spare, may be its end: one whose link says
/// `account` admission is, the log asked nothing; any other only while the log holds it.
///
/// # Errors
/// `4403` when the log does not hold it, `1013` while the store cannot be read.
pub(crate) async fn holds(
    relay: &Relay,
    account: &Sub,
    device: &DeviceId,
) -> Result<Admission, Close> {
    match relay.presence.admission_of(account, device) {
        Some(Admission::Account) => Ok(Admission::Account),
        Some(Admission::Log) | None => admits(relay, account, &[device])
            .await
            .map(|()| Admission::Log),
    }
}

/// Sends `frame` on `link`; a full queue drops it, as for every frame presence sends.
pub(crate) fn tell(link: &mpsc::Sender<LinkCmd>, frame: String) {
    let _told = link.try_send(LinkCmd::Text(frame));
}

/// What follows an entry taken into `account`'s log: the tip to every link; a removed device's
/// sockets ended and what it accepted ended `approver_gone`; a device newly trusted sent the
/// requests waiting for it.
pub(crate) async fn taken(relay: &Relay, account: &Sub, taken: &Taken) {
    tell_tip(relay, account, &taken.state);
    match &taken.change {
        Change::RemovedDevice(id) => {
            relay.fates.remove(account, &id.device());
            crate::enroll_tell::approver_gone(relay, account, &id.device()).await;
        }
        Change::Genesis(id) | Change::Added { device: id, .. } => {
            crate::enroll_tell::replay(relay, account, &id.device()).await;
        }
        Change::RemovedKey(_) | Change::Renamed(_) | Change::KeyAdded(_) => {}
    }
}
