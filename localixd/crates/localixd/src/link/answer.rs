//! Answering a browser's handshake on a stream, whichever way it came: one the relay carries
//! ([`super::stream`]) or one a page opened on the TCP port ([`super::local`]). Its first frame
//! opens `IK` under this machine's key (a device here, or a machine of the account whose trust
//! log agrees) or pairs under an invite's code (`XXpsk3`); a stream let in becomes a [`Served`]
//! for [`super::sealed`]. An open's message 1 carries the first record of the stream's channels
//! (`docs/channels.md`, "The handshake"): the device's `acp` channel opened, with its
//! `initialize`, and between machines where its trust log stands in the channel's params; message
//! 2 answers with the channel accepted, and where this machine's log stands. Every refusal is closed with its reason in the clear and said in
//! `access.log`, as the way it came. Nothing a frame holds is ever logged.

use std::sync::Arc;
use std::time::Duration;

pub(super) use localixd_channels::ACP;
use localixd_channels::{ChannelId, Class, Delivered, Endpoint, Role};
use localixd_contracts::access::DeviceGrant;
use localixd_contracts::link_e2e::PairingHello;
use localixd_core::{Level, Log};
use localixd_e2e::respond::{self, First};
use localixd_e2e::wire::Close;
use localixd_e2e::{FrameChannel, FrameOptions, KeyPair, Psk};
use localixd_link::frames::{self, Client};
use localixd_transport::{StreamFrames, StreamSender};
use localixd_trust::{Standing, payload};
use tokio::sync::{mpsc, oneshot};
use tokio::time::error::Elapsed;

use super::stream::{Held, Order, close_bounded, next};
use super::{Ask, KeeperMail, sealed};
use crate::access_log::{AccessEvent, Via};
use crate::adapters::Mailbox;
use crate::devices::{KeyRefusal, NotEnrolled};
use crate::log::Logger;
use crate::reading::Finder;
use crate::trust::TrustHandle;
use crate::twin::Twin;

/// How long a browser has to complete the Noise handshake on its stream (S6).
const HANDSHAKE_WITHIN: Duration = Duration::from_secs(30);

/// What answers a browser's handshake and hands its served stream to the shell: the same for a
/// stream the relay carries and one a page opened on the TCP port ([`super::local`]).
#[derive(Clone)]
pub(super) struct Responder {
    /// The daemon's identity.
    pub identity: Arc<KeyPair>,
    /// Where the handshake asks what only the keeper knows.
    pub keeper: mpsc::Sender<KeeperMail>,
    /// The shell's mailbox, where a served stream becomes a client connection.
    pub mailbox: Mailbox,
    /// What finds the files a device reads.
    pub find: Finder,
    /// What shows the screens of this machine's devices.
    pub twin: Twin,
    /// The log.
    pub log: Logger,
    /// The account's trust log.
    pub trust: Option<TrustHandle>,
    /// How the stream came, as `access.log` says it.
    pub via: Via,
    /// The link of a stream the relay brought; `None` for a page's own stream, which carries no
    /// word of the relay's.
    pub link: Option<u64>,
}

/// A stream whose browser proved its key: the device's grant, the sealed records both ways and
/// the stream's channels.
pub(super) struct Served {
    /// What the device may do.
    pub grant: DeviceGrant,
    /// The keys both ways.
    pub channel: FrameChannel,
    /// The stream's channels, as the handshake left them.
    pub endpoint: Endpoint,
    /// The `acp` channel an open's message 1 opened, and the messages it carried; none for a
    /// pairing, whose device opens it in its first record, on its grant as it is then.
    pub acp: Option<Acp>,
}

/// A stream's `acp` channel as the handshake opened it, and the messages it carried.
pub(super) type Acp = (ChannelId, Vec<Vec<u8>>);

/// An open's channels after message 1: its `acp` channel accepted and its first messages.
struct Opening {
    endpoint: Endpoint,
    acp: Acp,
}

/// Asks the keeper; `None` once it is gone (the daemon is ending).
pub(super) async fn ask<T>(
    keeper: &mpsc::Sender<KeeperMail>,
    make: impl FnOnce(oneshot::Sender<T>) -> Ask,
) -> Option<T> {
    let (reply, answer) = oneshot::channel();
    keeper.send(KeeperMail::Ask(make(reply))).await.ok()?;
    answer.await.ok()
}

/// A stream's handshake answered in time, or not: [`HANDSHAKE_WITHIN`] is its bound (S6).
type Answered = Result<Option<Served>, Elapsed>;

/// [`handshake`], within its bound.
pub(super) async fn in_time(
    dialing: &Responder,
    sender: &mut StreamSender,
    frames: &mut StreamFrames,
    held: &mut Held,
) -> Answered {
    tokio::time::timeout(HANDSHAKE_WITHIN, handshake(dialing, sender, frames, held)).await
}

/// What follows the handshake: a stream let in served sealed until either end or the keeper
/// closes it, one that was late closed; one refused is closed already, with why.
pub(super) async fn serve(
    answered: Answered,
    dialing: &Responder,
    (mut sender, frames, held): (StreamSender, StreamFrames, Held),
    orders: mpsc::Receiver<Order>,
) {
    match answered {
        Ok(Some(served)) => {
            let to = sealed::To {
                mailbox: dialing.mailbox.clone(),
                keeper: dialing.keeper.clone(),
                find: Arc::clone(&dialing.find),
                twin: dialing.twin.clone(),
                log: dialing.log,
            };
            sealed::serve(sender, frames, held, served, orders, to).await;
        }
        Ok(None) => {}
        Err(_late) => close_bounded(&mut sender, 1008, "no handshake in time").await,
    }
}

/// Answers the browser's handshake: its device and channel once it is let in,
/// or `None` once the stream is closed unserved (`4400` a frame that did not open, `4403` an
/// unknown or revoked key or no such invite, `4426` a first byte of another scheme).
#[expect(
    clippy::cognitive_complexity,
    reason = "over the limit when the lint came (2026-12-23); split when it next changes"
)]
async fn handshake(
    dialing: &Responder,
    sender: &mut StreamSender,
    frames: &mut StreamFrames,
    held: &mut Held,
) -> Option<Served> {
    let frame = next(frames, held).await?;
    let client = whose(dialing, frames).await;
    let refused = match respond::first(&dialing.identity, &frame) {
        Err(close) => close,
        Ok(First::Open(verdict)) => {
            let key = *verdict.key().as_bytes();
            match ask(&dialing.keeper, |reply| Ask::Identify {
                key,
                client,
                reply,
            })
            .await?
            {
                Err(KeyRefusal::UnknownKey) => Close::UnknownKey,
                Err(KeyRefusal::Revoked) => Close::Revoked,
                Ok(grant) => match admit(dialing, verdict, &key).await {
                    Ok((opened, opening)) => {
                        sender.send(opened.reply).await.ok()?;
                        let acp = Some(opening.acp);
                        let ends = (opening.endpoint, acp);
                        return Some(served(dialing, grant, opened.channel, ends));
                    }
                    Err(close) => close,
                },
            }
        }
        Ok(First::Pair(invite)) => {
            let nameplate = invite.nameplate().to_string();
            match ask(&dialing.keeper, |reply| Ask::Invite { nameplate, reply }).await? {
                None => Close::NoInvite,
                Some(held_invite) => {
                    let psk = Psk::from_bytes(held_invite.psk);
                    match invite.answer(&dialing.identity, &psk) {
                        Err(close) => close,
                        Ok((awaiting, second)) => {
                            sender.send(second).await.ok()?;
                            let third = next(frames, held).await?;
                            match pair(dialing, awaiting, &third, held_invite).await? {
                                Ok(served) => return Some(served),
                                Err(close) => close,
                            }
                        }
                    }
                }
            }
        }
    };
    refuse(dialing, sender, refused).await;
    None
}

/// Whose the stream is, by the relay's word before its first frame, read once that frame came
/// (`docs/link.md`, "Whose a stream is"). A relayed stream with no word tells the keeper, whose
/// account state then says the relay admits nobody by account; a page's own stream has none.
async fn whose(dialing: &Responder, frames: &StreamFrames) -> Client {
    let client = frames::client(frames.word());
    if let (Some(generation), Client::Unmarked) = (dialing.link, client) {
        drop(
            dialing
                .keeper
                .send(KeeperMail::Unmarked { generation })
                .await,
        );
    }
    client
}

/// Lets an open in: a browser as it is; a machine of the account only once its trust log and
/// this one's agree (`docs/link.md`, "Opening"). Its message 1's `acp` channel says in its params
/// where its log stands; a log further on is caught up with first, and one that is not in this
/// machine's history is a split, closed `4403 split` and kept for the person to settle. Message 2
/// accepts the channel saying where this machine's log stands.
async fn admit(
    dialing: &Responder,
    verdict: respond::IkVerdict,
    key: &[u8; 32],
) -> Result<(respond::Opened, Opening), Close> {
    let (mut endpoint, id, params) = opened_acp(verdict.payload())?;
    let trust = dialing.trust.as_ref();
    let machine = trust.is_some_and(|trust| {
        let now = trust.now();
        now.log
            .state()
            .and_then(|state| state.by_noise(key))
            .is_some()
    });
    let answer = match (trust, machine) {
        (Some(trust), true) => {
            let head = payload::read_answer(&params).ok_or(Close::Failed)?;
            if trust.peer(head).await == Standing::Split {
                return Err(Close::Split);
            }
            payload::answer(&trust.now().log.head())
        }
        (Some(_) | None, false) | (None, true) => Vec::new(),
    };
    let early = endpoint
        .accept(id, (&answer, Class::Interactive), ACP)
        .map_err(|_refused| Close::Protocol)?;
    let first = early
        .into_iter()
        .filter_map(Delivered::into_message)
        .collect();
    let reply = endpoint.session().next_record().unwrap_or_default();
    let opened = verdict.admit_saying(FrameOptions::records(), &reply)?;
    let opening = Opening {
        endpoint,
        acp: (id, first),
    };
    Ok((opened, opening))
}

/// The channels of an open's message 1: an `acp` channel, opened first, with its params; a
/// payload of the version before channels (the `initialize` itself, JSON) is told to update.
fn opened_acp(payload: &[u8]) -> Result<(Endpoint, ChannelId, Vec<u8>), Close> {
    if payload.first() == Some(&b'{') {
        return Err(Close::Outdated);
    }
    let mut endpoint = Endpoint::new(Role::Machine);
    let delivered = endpoint
        .receive(payload)
        .map_err(|_broken| Close::Protocol)?;
    match delivered.into_iter().next() {
        Some(Delivered::Opened {
            id,
            service,
            params,
        }) if service == "acp" => Ok((endpoint, id, params)),
        Some(_) | None => Err(Close::Protocol),
    }
}

/// The pairing's third message: the browser proves the code, says its name, and is made a
/// device of the invite's profile (`Some(Err)` is a close; `None`, the keeper gone).
async fn pair(
    dialing: &Responder,
    awaiting: respond::PairAwaitingThird,
    third: &[u8],
    invite: crate::invites::HeldInvite,
) -> Option<Result<Served, Close>> {
    let paired = match awaiting.read_third(third, FrameOptions::records()) {
        Ok(paired) => paired,
        Err(close) => return Some(Err(close)),
    };
    let Ok(hello) = serde_json::from_slice::<PairingHello>(&paired.hello) else {
        return Some(Err(Close::Failed));
    };
    let key = *paired.key.as_bytes();
    let name = invite.name.clone().unwrap_or(hello.name);
    let enrolled = ask(&dialing.keeper, |reply| Ask::Enrol {
        key,
        name,
        invite,
        reply,
    })
    .await?;
    Some(match enrolled {
        Ok(grant) => {
            let ends = (Endpoint::new(Role::Machine), None);
            Ok(served(dialing, grant, paired.channel, ends))
        }
        Err(said) => {
            let log = Log::new(Level::Warn, "link.enrol_failed").with("error", &said);
            dialing.log.write(&log);
            Err(match said {
                NotEnrolled::Giver(_) => Close::NoInvite,
                NotEnrolled::Failed(_) => Close::Failed,
            })
        }
    })
}

fn served(
    dialing: &Responder,
    grant: DeviceGrant,
    channel: FrameChannel,
    (endpoint, acp): (Endpoint, Option<Acp>),
) -> Served {
    dialing.log.access(&AccessEvent::Connect {
        device: grant.device.to_string(),
        via: dialing.via,
    });
    Served {
        grant,
        channel,
        endpoint,
        acp,
    }
}

/// Closes a stream it will not serve, with the reason in the clear, and says so (the reason
/// alone: never a frame), within a bound so a non-reading peer cannot hold the task (S6).
async fn refuse(dialing: &Responder, sender: &mut StreamSender, close: Close) {
    dialing.log.access(&AccessEvent::Refused {
        via: dialing.via,
        status: None,
        reason: close.reason().to_owned(),
    });
    close_bounded(sender, close.code(), close.reason()).await;
}
