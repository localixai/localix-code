//! One accepted listener connection: its HTTP head read, sent to the gate, and answered or
//! upgraded under a bounded timeout (S6).

use std::time::Duration;

use localixd_contracts::relay::{PROTOCOL, RECORD_BYTES};
use localixd_core::{Level, Log};
use localixd_transport::{CLIENT_MESSAGE_BYTES, Request, Response, read_request};
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::sync::{OwnedSemaphorePermit, mpsc, oneshot};

use super::gate::{Decision, Way};
use super::{Ask, ListenSetup, machine};
use crate::access_log::{AccessEvent, Via};
use crate::adapters::Accepted;
use crate::log::Logger;
use crate::shell::Mail;

/// How long one connection's HTTP read, response write, or WebSocket upgrade may take (S6).
const IO_WITHIN: Duration = Duration::from_secs(10);

/// A connection's id, a random UUID (v4), sent as `acp-connection-id` on its `101`.
fn connection_id() -> String {
    let mut bytes = [0_u8; 16];
    if localixd_e2e::random(&mut bytes).is_err() {
        return String::new();
    }
    let [a, b] = [6, 8];
    if let Some(byte) = bytes.get_mut(a) {
        *byte = (*byte & 0x0f) | 0x40;
    }
    if let Some(byte) = bytes.get_mut(b) {
        *byte = (*byte & 0x3f) | 0x80;
    }
    let hex = crate::devices::encode_hex(&bytes);
    let part = |from: usize, to: usize| hex.get(from..to).unwrap_or_default().to_owned();
    format!(
        "{}-{}-{}-{}-{}",
        part(0, 8),
        part(8, 12),
        part(12, 16),
        part(16, 20),
        part(20, 32)
    )
}

/// One accepted connection: its request read, decided, then answered or let in.
pub(super) async fn serve_one<S>(
    stream: S,
    way: Way,
    gate: mpsc::Sender<Ask>,
    setup: ListenSetup,
    permit: OwnedSemaphorePermit,
) where
    S: AsyncRead + AsyncWrite + Unpin + Send + 'static,
{
    let via = match way {
        Way::Socket => Via::Socket,
        Way::Tcp { .. } | Way::Pages => Via::Tcp,
        Way::Door => Via::Door,
    };
    let Ok(Ok(request)): Result<Result<Request<S>, _>, _> =
        tokio::time::timeout(IO_WITHIN, read_request(stream)).await
    else {
        return;
    };
    let (reply, decided) = oneshot::channel();
    let head = request.head().clone();
    if gate.send(Ask { way, head, reply }).await.is_err() {
        return;
    }
    let Ok(decision) = decided.await else {
        return;
    };
    let grant = match decision {
        Decision::Answer(response) => {
            drop(tokio::time::timeout(IO_WITHIN, request.respond(&response)).await);
            return;
        }
        Decision::Refused {
            response,
            status,
            reason,
        } => {
            setup.log.access(&AccessEvent::Refused {
                via,
                status: Some(status),
                reason: reason.to_owned(),
            });
            drop(tokio::time::timeout(IO_WITHIN, request.respond(&response)).await);
            return;
        }
        Decision::Upgrade(grant) => grant,
        Decision::Machine(device) => {
            return machine::carry(request, device, &setup, permit).await;
        }
        Decision::Local => {
            let stream_via = if way == Way::Door {
                Via::Door
            } else {
                Via::Local
            };
            local(request, &setup, stream_via, permit).await;
            return;
        }
    };
    upgrade_client(request, grant, via, &setup, permit).await;
}

/// What `upgrade` makes within [`IO_WITHIN`], the listener's `permit` given back either way; none
/// when it fails or is late, said in the log.
pub(super) async fn upgraded<T, E: std::fmt::Display>(
    log: Logger,
    permit: OwnedSemaphorePermit,
    upgrade: impl Future<Output = Result<T, E>>,
) -> Option<T> {
    let done = tokio::time::timeout(IO_WITHIN, upgrade).await;
    drop(permit);
    let why = match done {
        Ok(Ok(made)) => return Some(made),
        Ok(Err(error)) => error.to_string(),
        Err(_elapsed) => "timed out".to_owned(),
    };
    log.write(&Log::new(Level::Warn, "listen.upgrade_failed").with("error", why));
    None
}

/// Upgrades an admitted client connection and hands it to the shell.
async fn upgrade_client<S>(
    request: Request<S>,
    grant: localixd_contracts::access::DeviceGrant,
    via: Via,
    setup: &ListenSetup,
    permit: OwnedSemaphorePermit,
) where
    S: AsyncRead + AsyncWrite + Unpin + Send + 'static,
{
    let (revoke, revoked) = oneshot::channel();
    let id = connection_id();
    let headers = [("acp-connection-id", id.as_str())];
    let upgrade = request.upgrade(CLIENT_MESSAGE_BYTES, &headers, Some(revoked));
    let Some(lines) = upgraded(setup.log, permit, upgrade).await else {
        return;
    };
    setup.log.access(&AccessEvent::Connect {
        device: grant.device.to_string(),
        via,
    });
    let accepted = Accepted {
        lines,
        grant,
        ends_daemon: false,
        revoke: Some(revoke),
        regranted: None,
        listener: true,
    };
    drop(setup.mailbox.send(Mail::Open(accepted)).await);
}

/// A page's own stream (`/v1/local`): upgraded and handed to the link's keeper, which answers its
/// handshake; while the relay is off there are no account's devices to know it by.
async fn local<S>(request: Request<S>, setup: &ListenSetup, via: Via, permit: OwnedSemaphorePermit)
where
    S: AsyncRead + AsyncWrite + Unpin + Send + 'static,
{
    let Some(link) = &setup.link else {
        let off = Response::text(503, crate::relay::RELAY_OFF);
        drop(tokio::time::timeout(IO_WITHIN, request.respond(&off)).await);
        return;
    };
    // The peer has proved nothing yet, and no frame of a stream is larger than a record (S6).
    let upgrade = request.upgrade_stream(RECORD_BYTES, PROTOCOL);
    if let Some(socket) = upgraded(setup.log, permit, upgrade).await {
        link.local(socket, via).await;
    }
}
