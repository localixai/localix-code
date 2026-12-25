//! A connection to localixd over any pair of streams, a message a line. It has no task and no lock
//! of its own: whoever holds it drives it. What arrives while an answer is waited for is kept, in
//! order, for [`Connection::heard`].

use std::collections::VecDeque;

use tokio::io::{AsyncRead, AsyncWrite, AsyncWriteExt as _};
use tokio::sync::oneshot;

use crate::failed::{ConnectError, Failed};
use crate::handshake::{Speaker, hello, judge};
use crate::lines::Lines;
use crate::protocol::rpc::{Handles, Id, Notification, Request, Unread};
use crate::protocol::types::{ClientCapabilities, Implementation};
use crate::protocol::{Agent, Client, Event, Issue, Peer, Response, agent, client};

/// Something localixd asks or tells a client.
#[derive(Debug)]
#[allow(
    clippy::large_enum_variant,
    reason = "taken off a short queue once; with every method a side is sent, one is larger"
)]
pub enum Heard {
    /// It asks, and waits for the reply ([`Connection::respond`]). A question left unanswered stays
    /// open for the conversation's other clients.
    Request(client::Request),
    /// It tells.
    Notification(client::Notification),
    /// It no longer wants the answer to this request of its own; it is still to be given one.
    Cancelled(Id),
    /// It sent what nothing could be done with: a notification of another shape, a stray answer.
    Issue(Issue),
}

/// A connection, greeted.
#[derive(Debug)]
pub struct Connection<R, W> {
    peer: Peer<Client, Agent, ()>,
    lines: Lines<R>,
    writer: W,
    /// The bytes of messages not written yet: whoever waited for that may have gone, and the next
    /// message starts only where the last one ends.
    unsent: VecDeque<u8>,
    kept: VecDeque<Heard>,
    speaker: Speaker,
}

impl<R: AsyncRead + Unpin, W: AsyncWrite + Unpin> Connection<R, W> {
    /// Greets whoever is at the other end of the streams.
    ///
    /// # Errors
    ///
    /// When it does not answer, refuses, or is not one this SDK can go on with.
    pub async fn over(
        reader: R,
        writer: W,
        client: Implementation,
        can: ClientCapabilities,
    ) -> Result<Self, ConnectError> {
        let mut connection = Self {
            peer: Peer::new(),
            lines: Lines::of(reader),
            writer,
            unsent: VecDeque::new(),
            kept: VecDeque::new(),
            speaker: Speaker::Acp,
        };
        let hello = hello(client, can);
        let answer = connection.request::<agent::Initialize>(&hello).await?;
        connection.speaker = judge(&answer).map_err(ConnectError::Unfit)?;
        Ok(connection)
    }

    /// Who is at the other end.
    #[must_use]
    pub fn speaker(&self) -> &Speaker {
        &self.speaker
    }

    /// Asks, and waits for the answer. Dropped before it comes, the answer is let go when it does;
    /// what was asked is done all the same.
    ///
    /// # Errors
    ///
    /// When it is refused, the answer cannot be read, or the connection is over.
    pub async fn request<M: Request>(&mut self, params: &M::Params) -> Result<M::Result, Failed>
    where
        Agent: Handles<M>,
        M::Result: Send + 'static,
    {
        let (answer, mut answered) = oneshot::channel();
        let sent = self.peer.request::<M>(params, |given| {
            // Whoever asked may have gone.
            let _ = answer.send(given);
        });
        let sent = sent.map_err(|why| Failed::Unwritten {
            method: M::METHOD,
            why: why.to_string(),
        })?;
        self.write(&sent.text).await?;
        loop {
            self.read().await?;
            if let Ok(given) = answered.try_recv() {
                return given.map_err(|why| Failed::of(M::METHOD, why));
            }
        }
    }

    /// Tells, and waits for no answer.
    ///
    /// # Errors
    ///
    /// When the params cannot be written, or the connection is over.
    pub async fn notify<M: Notification>(&mut self, params: &M::Params) -> Result<(), Failed>
    where
        Agent: Handles<M>,
    {
        let text = self.peer.notify::<M>(params);
        let text = text.map_err(|why| Failed::Unwritten {
            method: M::METHOD,
            why: why.to_string(),
        })?;
        self.write(&text).await
    }

    /// Answers a request, with what its reply made.
    ///
    /// # Errors
    ///
    /// When the connection is over.
    pub async fn respond(&mut self, response: Response) -> Result<(), Failed> {
        match self.peer.respond(response) {
            Some(text) => self.write(&text).await,
            None => Ok(()),
        }
    }

    /// The next thing localixd asks or tells, as it was sent. It may be dropped and called again:
    /// nothing is lost.
    ///
    /// # Errors
    ///
    /// When the connection is over.
    pub async fn heard(&mut self) -> Result<Heard, Failed> {
        loop {
            if let Some(heard) = self.kept.pop_front() {
                return Ok(heard);
            }
            self.read().await?;
        }
    }

    /// What it asked or told already, if there is anything.
    pub fn heard_already(&mut self) -> Option<Heard> {
        self.kept.pop_front()
    }

    /// Reads one message, once what was left unsent is sent, and keeps what it asks or tells.
    async fn read(&mut self) -> Result<(), Failed> {
        self.send().await?;
        let line = self.lines.next().await.map_err(|_broken| Failed::Closed)?;
        let line = line.ok_or(Failed::Closed)?;
        for event in self.peer.receive(&line) {
            match event {
                Event::Request(asked) => self.kept.push_back(Heard::Request(asked)),
                Event::Notification(told) => self.kept.push_back(Heard::Notification(told)),
                Event::Cancelled(id) => self.kept.push_back(Heard::Cancelled(id)),
                Event::Send(text) => queue(&mut self.unsent, &text),
                // The last is one this build of the SDK does not have: another feature's, or a newer
                // daemon's.
                Event::Answer(())
                | Event::Issue(Issue::Notification {
                    why: Unread::Method,
                    ..
                }) => {}
                Event::Issue(issue) => self.kept.push_back(Heard::Issue(issue)),
            }
        }
        self.send().await
    }

    async fn write(&mut self, text: &str) -> Result<(), Failed> {
        queue(&mut self.unsent, text);
        self.send().await
    }

    /// Sends what is unsent. Dropped, it leaves what it did not send yet for the next call.
    async fn send(&mut self) -> Result<(), Failed> {
        let written = self.writer.write_all_buf(&mut self.unsent).await;
        let written = written.and(self.writer.flush().await);
        written.map_err(|_broken| Failed::Closed)
    }
}

/// A message is a line.
fn queue(unsent: &mut VecDeque<u8>, text: &str) {
    unsent.extend(text.as_bytes());
    unsent.push_back(b'\n');
}

#[cfg(test)]
#[path = "connection_tests.rs"]
mod tests;
