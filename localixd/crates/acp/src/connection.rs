//! One connection, whoever its peer is: one task that reads the peer's lines and hands what they
//! say to the shell, and writes the core's frames to the peer. It owns all it knows (what each
//! end owes the other, the lines that wait), so nothing is locked or asked for across tasks (P2).
//!
//! The two ways never wait for each other. The shell may be waiting for room in this
//! connection's outbox while the connection waits for room in the shell's mailbox: were either
//! wait to stop the other way, both would wait forever. So the loop below waits for all of them
//! at once, and takes whichever is ready in no fixed order, so that neither a peer that never
//! pauses nor a core that never does holds the other way back.
//!
//! What waits is bounded (S6): one line of the peer's is read at a time, and the next only when
//! the shell has taken what this one said; of the core's frames at most [`BACKLOG`] are taken,
//! and the next only when these are out.

use std::collections::VecDeque;
use std::io;
use std::pin::pin;

use futures::future::{Fuse, FusedFuture as _, FutureExt as _};
use futures::{Sink, Stream, StreamExt as _};
use localixd_contracts::acp::Error;
use localixd_contracts::frame::{AskId, Inbound, ReqId, ToClient, ToHarness};
use localixd_contracts::json::Json;
use serde_json::Value;
use tokio::sync::oneshot;

use crate::envelope::{self, Message, Unread};
use crate::outbox::{Inbox, Msg};
use crate::owed::{Asked, Owed};
use crate::writer::Writer;
use crate::{AcpError, Deliver, ids};

/// How many messages a connection takes from its outbox at once, to be written together.
pub const BACKLOG: usize = 32;

/// A frame of the core's, whichever peer it is for.
pub(crate) enum Out {
    /// The answer to the peer's request.
    Answer(ReqId, Result<Json, Error>),
    /// A notification.
    Notify(&'static str, Json),
    /// A request of the core's.
    Ask(AskId, &'static str, Value),
    /// A request that could not be written: the core hears why.
    Unsaid(AskId, Error),
    /// A request the core takes back.
    Withdraw(AskId),
}

impl From<ToClient> for Out {
    fn from(frame: ToClient) -> Self {
        match frame {
            ToClient::Answer { req, result } => Self::Answer(req, result),
            ToClient::Notify { method, params } => Self::Notify(method, params),
            ToClient::Ask {
                ask,
                method,
                params,
            } => Self::Ask(ask, method, params),
            ToClient::Withdraw(ask) => Self::Withdraw(ask),
        }
    }
}

impl From<ToHarness> for Out {
    fn from(frame: ToHarness) -> Self {
        match frame {
            ToHarness::Initialize { ask, request } => match serde_json::to_value(&*request) {
                Ok(params) => Self::Ask(ask, "initialize", params),
                Err(error) => Self::Unsaid(ask, Error::internal_error().data(error.to_string())),
            },
            ToHarness::Request {
                ask,
                method,
                params,
            } => Self::Ask(ask, method, params),
            ToHarness::Notify { method, params } => Self::Notify(method, params.into()),
            ToHarness::Answer { req, result } => Self::Answer(req, result.map(Json::from)),
            ToHarness::Withdraw(ask) => Self::Withdraw(ask),
        }
    }
}

/// Who is on the other end: what the end of what it says means for the connection.
pub(crate) enum Peer {
    /// A harness: once its output ends it is gone, and so is whoever would read an answer. Its
    /// input may close first; what it said before is still read to the end.
    Harness,
    /// A client: it is answered every request it sent before the connection ends, but for the
    /// turns of a v1 client, which hold nothing open (D3, D6).
    Client {
        /// Told once when only turns are left: the connection the daemon ends with, which then
        /// stays until the shell closes it. Any other ends there.
        quiet: Option<oneshot::Sender<()>>,
        /// Whether it stays.
        stays: bool,
    },
}

impl Peer {
    /// Whether the connection is over, now that the peer has said all it will.
    fn over(&mut self, owed: &Owed) -> bool {
        match self {
            Self::Harness => true,
            Self::Client { quiet, stays } => {
                let only_turns = owed.only_turns();
                if only_turns && let Some(quiet) = quiet.take() {
                    let _gone = quiet.send(());
                }
                owed.is_empty() || (only_turns && !*stays)
            }
        }
    }
}

/// Runs one connection over the transport's sink of lines and stream of lines until its peer or
/// the shell ends it, then fails what the core still waits for from this peer and says
/// [`Inbound::Closed`].
pub(crate) async fn run<F, O, I, D>(
    (sink, stream): (O, I),
    deliver: &D,
    inbox: Inbox<F>,
    peer: Peer,
) -> Result<(), AcpError>
where
    F: Into<Out>,
    O: Sink<String, Error = io::Error> + Unpin,
    I: Stream<Item = io::Result<String>>,
    D: Deliver,
{
    let mut connection = Connection {
        writer: Writer::new(sink, inbox.gate.clone()),
        peer,
        owed: Owed::default(),
        asked: Asked::beginning(),
        heard: VecDeque::new(),
        refusing: false,
        failed: None,
    };
    let ended = connection.drive(stream, deliver, inbox).await;
    connection.writer.close().await;
    for ask in connection.asked.rest() {
        let gone = Error::internal_error().data("the connection closed before an answer");
        let result = Err(gone);
        if !deliver.deliver(Inbound::Answer { ask, result }).await {
            break;
        }
    }
    deliver.deliver(Inbound::Closed).await;
    ended.and(connection.failed.map_or(Ok(()), Err))
}

struct Connection<O> {
    writer: Writer<O>,
    peer: Peer,
    owed: Owed,
    asked: Asked,
    /// What the shell is to hear, oldest first.
    heard: VecDeque<Inbound>,
    /// Whether a refusal of the peer's own line waits to be written: its next line is read after
    /// it, so a peer that sends nonsense and reads nothing keeps one line here, not all of them.
    refusing: bool,
    /// Why nothing more is written to a harness still being heard.
    failed: Option<AcpError>,
}

impl<O> Connection<O>
where
    O: Sink<String, Error = io::Error> + Unpin,
{
    async fn drive<F, I, D>(
        &mut self,
        lines: I,
        deliver: &D,
        inbox: Inbox<F>,
    ) -> Result<(), AcpError>
    where
        F: Into<Out>,
        I: Stream<Item = io::Result<String>>,
        D: Deliver,
    {
        let Inbox { mut frames, gate } = inbox;
        let mut lines = pin!(lines);
        let mut cut_off = pin!(gate.cut_off());
        // The frame on its way to the shell, when there is one.
        let mut handing = pin!(Fuse::terminated());
        let mut taken = Vec::with_capacity(BACKLOG);
        // Whether the peer may say more, and whether the core may.
        let (mut reading, mut taking) = (true, true);
        while !self.writer.cut() {
            if handing.is_terminated() {
                if let Some(frame) = self.heard.pop_front() {
                    handing.set(deliver.deliver(frame).fuse());
                } else if !reading && self.peer.over(&self.owed) && self.writer.idle() {
                    break;
                }
            }
            if !taking && self.writer.idle() {
                break;
            }
            tokio::select! {
                () = &mut cut_off => {}
                alive = &mut handing => if !alive {
                    break;
                },
                line = lines.next(), if reading && !self.refusing && handing.is_terminated() => {
                    match line {
                        Some(line) => self.read(&line.map_err(AcpError::Read)?)?,
                        None => reading = false,
                    }
                }
                _count = frames.recv_many(&mut taken, BACKLOG),
                    if taking && self.writer.idle() && self.heard.len() < BACKLOG =>
                {
                    taking = self.take(&mut taken)?;
                }
                written = self.writer.write(), if !self.writer.idle() => self.written(written)?,
            }
        }
        Ok(())
    }

    /// A line of the peer's: what it says is for the shell, what is wrong with it for the peer.
    fn read(&mut self, line: &str) -> Result<(), AcpError> {
        let heard = match Message::read(line) {
            Ok(Message::Request {
                id,
                method,
                mut params,
            }) => {
                if let Some(named) = ids::named_by_harness(&method, &params) {
                    ids::for_core(&mut params, self.asked.ask_of(&named));
                }
                Inbound::Request {
                    req: self.owed.keep(id, &method),
                    method,
                    params,
                }
            }
            Ok(Message::Notification { method, mut params }) => {
                if let Some(named) = ids::cancelled_by_peer(&method, &params) {
                    ids::cancel_for_core(&mut params, self.owed.req_of(&named));
                }
                Inbound::Notification { method, params }
            }
            Ok(Message::Answer { id, result }) => match self.asked.answered(&id) {
                Some(ask) => Inbound::Answer { ask, result },
                None => return Ok(()),
            },
            Err(Unread::Answer(id)) => match id.and_then(|id| self.asked.answered(&id)) {
                Some(ask) => {
                    let unreadable = Error::internal_error()
                        .data("the answer has neither one result nor one error");
                    let result = Err(unreadable);
                    Inbound::Answer { ask, result }
                }
                None => return Ok(()),
            },
            Err(Unread::Refused { id, error }) => {
                // A harness that closed its input is told nothing, and is still heard.
                self.refusing = self.writer.open();
                return self.write(envelope::answer(&id, Err::<&Json, _>(&error)));
            }
        };
        self.heard.push_back(heard);
        Ok(())
    }

    /// The core's frames in their order, up to the shell's word to close; whether more may come.
    fn take<F: Into<Out>>(&mut self, taken: &mut Vec<Msg<F>>) -> Result<bool, AcpError> {
        // None came: whoever could send one is gone.
        let mut more = !taken.is_empty();
        for msg in taken.drain(..) {
            match msg {
                Msg::Frame(frame) => self.say(frame.into())?,
                Msg::Close => {
                    more = false;
                    break;
                }
            }
        }
        Ok(more)
    }

    /// A frame of the core's, as the peer reads it.
    fn say(&mut self, frame: Out) -> Result<(), AcpError> {
        let line = match frame {
            Out::Answer(req, result) => match self.owed.answer(req, &result) {
                Some(id) => envelope::answer(&id, result.as_ref()),
                None => return Ok(()),
            },
            Out::Notify(method, params) => {
                envelope::notification(method, Some(&params).filter(|params| !params.is_null()))
            }
            Out::Ask(ask, method, mut params) => match self.askable(method, &mut params) {
                Ok(()) => {
                    let id = self.asked.keep(ask);
                    let params = Some(&params).filter(|params| !params.is_null());
                    envelope::request(&id, method, params)
                }
                Err(error) => return self.say(Out::Unsaid(ask, error)),
            },
            Out::Unsaid(ask, error) => {
                let result = Err(error);
                self.heard.push_back(Inbound::Answer { ask, result });
                return Ok(());
            }
            Out::Withdraw(ask) => match self.asked.withdraw(ask) {
                Some(id) => envelope::notification(ids::CANCEL, Some(&ids::cancel(&id))),
                None => return Ok(()),
            },
        };
        self.write(line)
    }

    /// Puts a line among those that wait for the transport.
    fn write(&mut self, line: serde_json::Result<String>) -> Result<(), AcpError> {
        let line = line.map_err(io::Error::from).map_err(AcpError::Write)?;
        self.writer.push(line);
        Ok(())
    }

    /// Makes a request ready for the peer, or says why it cannot be asked: a question tied to a
    /// call of the client's names the call as the client does (`ids`).
    fn askable(&self, method: &str, params: &mut Value) -> Result<(), Error> {
        if !self.writer.open() {
            return Err(Error::internal_error().data("the harness no longer reads its input"));
        }
        let Some(req) = ids::named_by_core(method, params) else {
            return Ok(());
        };
        let id = self.owed.wire_id(req).ok_or_else(|| {
            Error::invalid_params().data("the call this question is tied to was answered")
        })?;
        ids::for_client(params, id);
        Ok(())
    }

    /// How a write ended. A client that takes nothing more is gone; a harness is heard to its
    /// end, since what it said last may still be in its pipe.
    fn written(&mut self, written: io::Result<()>) -> Result<(), AcpError> {
        self.refusing = false;
        let Err(error) = written else {
            return Ok(());
        };
        let error = AcpError::Write(error);
        match self.peer {
            Peer::Client { .. } => Err(error),
            Peer::Harness => {
                self.writer.give_up();
                self.failed = Some(error);
                Ok(())
            }
        }
    }
}
