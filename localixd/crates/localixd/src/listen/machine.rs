//! The socket's `?machine=<device>` (`localixd acp --machine`): the connection upgraded as any
//! other, then carried to that machine by the relay's client ([`crate::relay::Machines`]) on a
//! task of its own, never handed to the core: the machine it reaches answers it. While the relay is
//! off its `initialize` is answered with why, so the client says it.

use localixd_contracts::ext::machines::MachineId;
use localixd_core::{Level, Log};
use localixd_transport::{CLIENT_MESSAGE_BYTES, Request};
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::sync::OwnedSemaphorePermit;

use super::ListenSetup;
use super::serve::upgraded;

/// Upgrades `request` and carries it to `device`.
pub(super) async fn carry<S>(
    request: Request<S>,
    device: MachineId,
    setup: &ListenSetup,
    permit: OwnedSemaphorePermit,
) where
    S: AsyncRead + AsyncWrite + Unpin + Send + 'static,
{
    let upgrade = request.upgrade(CLIENT_MESSAGE_BYTES, &[], None);
    let Some(lines) = upgraded(setup.log, permit, upgrade).await else {
        return;
    };
    setup
        .log
        .write(&Log::new(Level::Info, "machines.carried").with("device", device.as_str()));
    if let Some(machines) = &setup.machines {
        return machines.carry(device, lines).await;
    }
    let (mut to_client, mut from_client) = lines;
    if let Some(first) = crate::relay::first_line(&mut from_client).await {
        crate::relay::refuse(&mut to_client, &first, crate::relay::RELAY_OFF).await;
    }
}
