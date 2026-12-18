//! A harness's connection, driven as the SDK's raw client: the core's frames go out through the
//! SDK and whatever the harness sends is handed to the shell as frames, the envelope taken off.
//! Outbound frames are credit-bounded against the transport (`Credited`, S6) so a wedged harness
//! backpressures its outbox and can be cut without unbounded SDK queueing.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use agent_client_protocol::{
    Agent, Builder, Client, ConnectionTo, Dispatch, Lines, RawJsonRpcId, RequestCancellationHandle,
    Responder, UntypedMessage,
};
use futures::{Sink, Stream};
use localixd_contracts::acp::Error;
use localixd_contracts::frame::{AskId, Inbound, ReqId, ToHarness};
use serde_json::Value;
use tokio::sync::oneshot;

use crate::credit::{Credited, Credits};
use crate::ids;
use crate::outbox::{Inbox, Msg, Outbox};
use crate::owed::Kind;
use crate::{AcpError, Deliver};

/// Drives one harness's connection over `(sink, stream)` until its output ends, the shell closes
/// it, or the shell cuts it ([`Outbox::cut`]), then delivers [`Inbound::Closed`]. At most
/// [`BACKLOG`](crate::BACKLOG) messages wait between the connection and its transport (S6).
///
/// # Errors
/// [`AcpError::Connection`] when the SDK ends the connection with an error.
pub async fn drive_harness<O, I, D>(
    (sink, stream): (O, I),
    deliver: D,
    outbox: Outbox<ToHarness>,
    inbox: Inbox<ToHarness>,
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
    let driven = Builder::new(Client)
        .name("localixd")
        .on_receive_dispatch(
            async move |dispatch: Dispatch, _connection: ConnectionTo<Agent>| {
                match dispatch {
                    Dispatch::Request(UntypedMessage { method, mut params }, responder) => {
                        let req = ReqId::new(numbers.fetch_add(1, Ordering::Relaxed));
                        if let Some(named) = ids::named_by_harness(&method, &params) {
                            ids::for_core(&mut params, lookup(&keeper, named).await);
                        }
                        if keeper
                            .keep(Msg::Keep(req, Box::new(responder), Kind::Other))
                            .await
                        {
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
        .connect_with(lines, async move |connection: ConnectionTo<Agent>| {
            run(&connection, inbox, &outbox, &deliver).await;
            Ok(())
        })
        .await;
    closing.deliver(Inbound::Closed).await;
    driven.map_err(AcpError::Connection)
}

async fn run<D: Deliver>(
    connection: &ConnectionTo<Agent>,
    mut inbox: Inbox<ToHarness>,
    outbox: &Outbox<ToHarness>,
    deliver: &D,
) {
    let credits = inbox.1.clone();
    let mut kept: BTreeMap<ReqId, Box<Responder<Value>>> = BTreeMap::new();
    let mut sent: Sent = BTreeMap::new();
    loop {
        let msg = tokio::select! {
            biased;
            () = credits.cut_off() => return,
            msg = inbox.0.recv() => msg,
            () = connection.incoming_closed() => None,
        };
        let alive = match msg {
            None | Some(Msg::Close) => false,
            Some(Msg::Keep(req, responder, _)) => {
                kept.insert(req, responder);
                true
            }
            Some(Msg::Settled(ask)) => {
                sent.remove(&ask);
                true
            }
            Some(Msg::Owed(named, answer)) => {
                let req =
                    (kept.iter()).find_map(|(req, kept)| (*kept.id() == named).then_some(*req));
                let _gone = answer.send(req);
                true
            }
            Some(Msg::Lookup(named, answer)) => {
                let ask = (sent.iter()).find_map(|(ask, (id, _))| (*id == named).then_some(*ask));
                let _gone = answer.send(ask);
                true
            }
            Some(Msg::Frame(frame)) => {
                let ways = Ways {
                    connection,
                    outbox,
                    deliver,
                    credits: &credits,
                };
                hand(frame, &ways, &mut kept, &mut sent).await
            }
        };
        if !alive {
            return;
        }
    }
}

struct Ways<'a, D> {
    connection: &'a ConnectionTo<Agent>,
    outbox: &'a Outbox<ToHarness>,
    deliver: &'a D,
    credits: &'a Credits,
}

async fn hand<D: Deliver>(
    frame: ToHarness,
    ways: &Ways<'_, D>,
    kept: &mut BTreeMap<ReqId, Box<Responder<Value>>>,
    sent: &mut Sent,
) -> bool {
    let Ways {
        connection,
        outbox: _,
        deliver,
        credits,
    } = *ways;
    match frame {
        ToHarness::Initialize { ask, request } => match serde_json::to_value(&*request) {
            Ok(params) => send(ways, sent, (ask, "initialize", params)).await,
            Err(error) => {
                let error = Error::internal_error().data(error.to_string());
                deliver
                    .deliver(Inbound::Answer {
                        ask,
                        result: Err(error),
                    })
                    .await
            }
        },
        ToHarness::Request {
            ask,
            method,
            params,
        } => send(ways, sent, (ask, method, params)).await,
        ToHarness::Notify { method, params } => {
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
        ToHarness::Answer { req, result } => match kept.remove(&req) {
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
        ToHarness::Withdraw(ask) => match sent.remove(&ask) {
            None => true,
            Some((_, handle)) => {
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

async fn owed_req(keeper: &Outbox<ToHarness>, named: RawJsonRpcId) -> Option<ReqId> {
    let (answer, answered) = oneshot::channel();
    if !keeper.keep(Msg::Owed(named, answer)).await {
        return None;
    }
    answered.await.ok().flatten()
}

async fn lookup(keeper: &Outbox<ToHarness>, named: RawJsonRpcId) -> Option<AskId> {
    let (answer, answered) = oneshot::channel();
    if !keeper.keep(Msg::Lookup(named, answer)).await {
        return None;
    }
    answered.await.ok().flatten()
}

type Sent = BTreeMap<AskId, (RawJsonRpcId, RequestCancellationHandle)>;

async fn send<D: Deliver>(
    ways: &Ways<'_, D>,
    sent: &mut Sent,
    (ask, method, params): (AskId, &str, Value),
) -> bool {
    let message = match UntypedMessage::new(method, params) {
        Ok(message) => message,
        Err(error) => {
            return ways
                .deliver
                .deliver(Inbound::Answer {
                    ask,
                    result: Err(error.into()),
                })
                .await;
        }
    };
    let Some(credit) = ways.credits.take().await else {
        return false;
    };
    let answer = answered(ways.outbox, ways.deliver, ask);
    let request = ways.connection.send_request(message);
    sent.insert(ask, (request.id().clone(), request.cancellation_handle()));
    if request
        .on_receiving_result(move |result| answer(result.map(Ok)))
        .is_ok()
    {
        ways.credits.commit(credit);
        true
    } else {
        sent.remove(&ask);
        false
    }
}

type Outcome = Result<Result<Value, Error>, agent_client_protocol::Error>;
type Delivered = futures::future::BoxFuture<'static, Result<(), agent_client_protocol::Error>>;

fn answered<D: Deliver>(
    outbox: &Outbox<ToHarness>,
    deliver: &D,
    ask: AskId,
) -> impl FnOnce(Outcome) -> Delivered + Send + 'static {
    let (deliver, settled) = (deliver.clone(), outbox.clone());
    move |result| {
        Box::pin(async move {
            // Deliver the inbound answer before settling bookkeeping so outbound backpressure
            // cannot stall an incoming harness answer to the core (P2, S6).
            let result = result.map_err(Error::from).and_then(|inner| inner);
            deliver.deliver(Inbound::Answer { ask, result }).await;
            settled.keep(Msg::Settled(ask)).await;
            Ok(())
        })
    }
}
