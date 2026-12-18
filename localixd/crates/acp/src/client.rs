//! A client's connection, served as the SDK's raw agent: whatever the client sends is handed to
//! the shell as frames, and the core's frames go out through the SDK. The connection is
//! version-neutral (the SDK's `Builder::new`, "for protocol-routing infrastructure that validates
//! `initialize` itself"): the shell reads the version the client's `initialize` asks and speaks
//! the one it selects (D3).

use std::collections::BTreeMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use agent_client_protocol::{
    Agent, Builder, Client, ConnectionTo, Dispatch, Lines, RawJsonRpcId, UntypedMessage,
};
use futures::{Sink, Stream};
use localixd_contracts::acp::Error;
use localixd_contracts::frame::{AskId, Inbound, ReqId, ToClient};
use serde_json::Value;
use tokio::sync::oneshot;

use crate::credit::{Credited, Credits};
use crate::ids;
use crate::outbox::{Inbox, Msg, Outbox};
use crate::owed::{Kind, Owed};
use crate::{AcpError, Deliver};

/// Serves one client's connection over the transport's `lines` (its sink of lines and its stream)
/// until it closes, the shell closes it or the shell cuts it ([`Outbox::cut`]), then delivers
/// [`Inbound::Closed`]. `outbox` and `inbox` are the two halves of the connection's
/// [`outbox`](crate::outbox()). At most [`BACKLOG`](crate::BACKLOG) messages wait between the
/// connection and its transport (`credit`, S6).
///
/// When the client's input ends and only turns remain (`owed.only_turns()`, D6): if `quiet` is
/// `Some(tx)` (a connection that ends the daemon), `tx` is signalled so the shell initiates
/// shutdown; if `quiet` is `None`, the connection ends directly without sending through `outbox`
/// (avoiding self-deadlock on a full outbox, P2).
///
/// # Errors
/// [`AcpError::Connection`] when the SDK ends the connection with an error (the transport
/// failed).
pub async fn serve_client<O, I, D>(
    (sink, stream): (O, I),
    deliver: D,
    outbox: Outbox<ToClient>,
    inbox: Inbox<ToClient>,
    quiet: Option<oneshot::Sender<()>>,
) -> Result<(), AcpError>
where
    O: Sink<String, Error = std::io::Error> + Send + Unpin + 'static,
    I: Stream<Item = std::io::Result<String>> + Send + 'static,
    D: Deliver,
{
    let lines = Lines::new(Credited::new(sink, inbox.1.clone()), stream);
    let numbers = Arc::new(AtomicU64::new(1));
    let handed = deliver.clone();
    let keeper = outbox.clone();
    let closing = deliver.clone();
    let served = Builder::new(Agent)
        .name("localixd")
        .on_receive_dispatch(
            async move |dispatch: Dispatch, _connection: ConnectionTo<Client>| {
                match dispatch {
                    Dispatch::Request(UntypedMessage { method, params }, responder) => {
                        let req = ReqId::new(numbers.fetch_add(1, Ordering::Relaxed));
                        let kept = Msg::Keep(req, Box::new(responder), Kind::of(&method));
                        if keeper.keep(kept).await {
                            handed
                                .deliver(Inbound::Request {
                                    req,
                                    method,
                                    params,
                                })
                                .await;
                        }
                    }
                    Dispatch::Notification(UntypedMessage { method, mut params }) => {
                        if let Some(named) = ids::cancelled_by_peer(&method, &params) {
                            ids::cancel_for_core(&mut params, owed_req(&keeper, named).await);
                        }
                        handed
                            .deliver(Inbound::Notification { method, params })
                            .await;
                    }
                    Dispatch::Response(result, router) => router.route_with_result(result)?,
                }
                Ok(())
            },
            agent_client_protocol::on_receive_dispatch!(),
        )
        .connect_with(lines, async move |connection: ConnectionTo<Client>| {
            Ok(run(&connection, (inbox, quiet), &outbox, &deliver).await)
        })
        .await;
    let served = served.map(drop);
    closing.deliver(Inbound::Closed).await;
    served.map_err(AcpError::Connection)
}

/// What a connection's task leaves when it ends: the answers it still owed and the messages not
/// taken yet, which hold responders too; the caller drops them once the connection has ended.
struct Leftover {
    _owed: Owed,
    _inbox: Inbox<ToClient>,
}

/// The connection's task: takes the outbox in order until the shell closes it, the client cannot
/// be written to, or the client's input has ended and no non-turn request of its waits.
async fn run<D: Deliver>(
    connection: &ConnectionTo<Client>,
    (mut inbox, mut quiet): (Inbox<ToClient>, Option<oneshot::Sender<()>>),
    outbox: &Outbox<ToClient>,
    deliver: &D,
) -> Leftover {
    let credits = inbox.1.clone();
    let mut owed = Owed::default();
    let mut sent = BTreeMap::new();
    let close_on_quiet = quiet.is_none();
    let mut input_ended = false;
    loop {
        if input_ended {
            if owed.only_turns() {
                if close_on_quiet {
                    return Leftover {
                        _owed: owed,
                        _inbox: inbox,
                    };
                }
                if let Some(quiet) = quiet.take() {
                    let _gone = quiet.send(());
                }
            }
            if owed.is_empty() {
                return Leftover {
                    _owed: owed,
                    _inbox: inbox,
                };
            }
        }
        let msg = tokio::select! {
            biased;
            () = credits.cut_off() => return Leftover { _owed: owed, _inbox: inbox },
            msg = inbox.0.recv() => msg,
            () = connection.incoming_closed(), if !input_ended => {
                input_ended = true;
                continue;
            }
        };
        match msg {
            None | Some(Msg::Close) => {
                return Leftover {
                    _owed: owed,
                    _inbox: inbox,
                };
            }
            Some(Msg::Keep(req, responder, kind)) => owed.keep(req, responder, kind),
            Some(Msg::Settled(ask)) => {
                sent.remove(&ask);
            }
            Some(Msg::Lookup(_, answer)) => tell(answer, None),
            Some(Msg::Owed(named, answer)) => tell(answer, owed.req_of(&named)),
            Some(Msg::Frame(frame)) => {
                let ways = Ways {
                    connection,
                    outbox,
                    deliver,
                    credits: &credits,
                };
                if !hand(frame, &ways, &mut owed, &mut sent).await {
                    return Leftover {
                        _owed: owed,
                        _inbox: inbox,
                    };
                }
            }
        }
    }
}

struct Ways<'a, D> {
    connection: &'a ConnectionTo<Client>,
    outbox: &'a Outbox<ToClient>,
    deliver: &'a D,
    credits: &'a Credits,
}

/// Hands one frame of the core's to the SDK; `false` when the connection is to end. Each message
/// handed to the SDK acquires and commits a credit (`credit`, S6); failures before queuing drop
/// the RAII permit automatically without inflating available permits.
async fn hand<D: Deliver>(
    frame: ToClient,
    ways: &Ways<'_, D>,
    owed: &mut Owed,
    sent: &mut BTreeMap<AskId, agent_client_protocol::RequestCancellationHandle>,
) -> bool {
    let Ways {
        connection,
        outbox,
        deliver,
        credits,
    } = *ways;
    match frame {
        ToClient::Answer { req, result } => match owed.take(req, &result) {
            None => true,
            Some(responder) => {
                let Some(credit) = credits.take().await else {
                    return false;
                };
                if responder
                    .respond_with_result(result.map_err(Into::into))
                    .is_ok()
                {
                    credits.commit(credit);
                    true
                } else {
                    false
                }
            }
        },
        ToClient::Notify { method, params } => {
            let Some(credit) = credits.take().await else {
                return false;
            };
            if UntypedMessage::new(method, params)
                .and_then(|message| connection.send_notification(message))
                .is_ok()
            {
                credits.commit(credit);
                true
            } else {
                false
            }
        }
        ToClient::Ask {
            ask,
            method,
            mut params,
        } => {
            if let Err(error) = tied(owed, method, &mut params) {
                return !matches!(failed(deliver, ask, error).await, Asked::Gone);
            }
            let Some(credit) = credits.take().await else {
                return false;
            };
            match ask_client(connection, outbox, deliver, ask, method, params).await {
                Asked::Sent(handle) => {
                    credits.commit(credit);
                    sent.insert(ask, handle);
                    true
                }
                Asked::Failed => true,
                Asked::Gone => false,
            }
        }
        ToClient::Withdraw(ask) => match sent.remove(&ask) {
            None => true,
            Some(handle) => {
                let Some(credit) = credits.take().await else {
                    return false;
                };
                if handle.cancel().is_ok() {
                    credits.commit(credit);
                    true
                } else {
                    false
                }
            }
        },
    }
}

fn tell<T>(answer: oneshot::Sender<T>, value: T) {
    let _gone = answer.send(value);
}

enum Asked {
    Sent(agent_client_protocol::RequestCancellationHandle),
    Failed,
    Gone,
}

async fn owed_req(keeper: &Outbox<ToClient>, named: RawJsonRpcId) -> Option<ReqId> {
    let (answer, answered) = oneshot::channel();
    if !keeper.keep(Msg::Owed(named, answer)).await {
        return None;
    }
    answered.await.ok().flatten()
}

fn tied(owed: &Owed, method: &str, params: &mut Value) -> Result<(), Error> {
    let Some(req) = ids::named_by_core(method, params) else {
        return Ok(());
    };
    let id = owed.wire_id(req).ok_or_else(|| {
        Error::invalid_params().data("the call this question is tied to was answered")
    })?;
    ids::for_client(params, &id);
    Ok(())
}

async fn failed<D: Deliver>(deliver: &D, ask: AskId, error: Error) -> Asked {
    let result = Err(error);
    if deliver.deliver(Inbound::Answer { ask, result }).await {
        Asked::Failed
    } else {
        Asked::Gone
    }
}

async fn ask_client<D: Deliver>(
    connection: &ConnectionTo<Client>,
    outbox: &Outbox<ToClient>,
    deliver: &D,
    ask: AskId,
    method: &'static str,
    params: Value,
) -> Asked {
    let message = match UntypedMessage::new(method, params) {
        Ok(message) => message,
        Err(error) => return failed(deliver, ask, error.into()).await,
    };
    let request = connection.send_request(message);
    let handle = request.cancellation_handle();
    let (deliver, settled) = (deliver.clone(), outbox.clone());
    let registered = request.on_receiving_result(move |result| async move {
        // Deliver the inbound answer before settling bookkeeping so outbound backpressure cannot
        // stall an incoming answer to the core (P2, S6).
        deliver
            .deliver(Inbound::Answer {
                ask,
                result: result.map_err(Into::into),
            })
            .await;
        settled.keep(Msg::Settled(ask)).await;
        Ok(())
    });
    if registered.is_ok() {
        Asked::Sent(handle)
    } else {
        Asked::Gone
    }
}
