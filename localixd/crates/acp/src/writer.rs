//! A connection's way out: the lines its transport has not taken yet, written together. A write
//! to a socket or a pipe is a system call, so lines that wait together share one: the transport
//! is given them all and flushed once.

use std::collections::VecDeque;
use std::future::poll_fn;
use std::io;
use std::pin::Pin;
use std::task::{Context, Poll, ready};

use futures::{Sink, SinkExt as _};

use crate::outbox::Gate;

/// The transport's sink and what waits for it.
pub(crate) struct Writer<O> {
    /// None once a write failed: the peer takes nothing more.
    sink: Option<O>,
    /// The lines the sink has not taken.
    lines: VecDeque<String>,
    /// Whether all it took is out.
    flushed: bool,
    /// Whether it took nothing when last asked.
    stalled: bool,
    gate: Gate,
}

impl<O> Writer<O>
where
    O: Sink<String, Error = io::Error> + Unpin,
{
    pub(crate) fn new(sink: O, gate: Gate) -> Self {
        Self {
            sink: Some(sink),
            lines: VecDeque::new(),
            flushed: true,
            stalled: false,
            gate,
        }
    }

    /// Whether everything given to it is out.
    pub(crate) fn idle(&self) -> bool {
        self.lines.is_empty() && self.flushed
    }

    /// Whether the peer still takes what is written.
    pub(crate) const fn open(&self) -> bool {
        self.sink.is_some()
    }

    /// Whether the shell cut the connection: nothing more is written.
    pub(crate) fn cut(&self) -> bool {
        self.gate.is_cut()
    }

    /// Adds a line to what waits.
    pub(crate) fn push(&mut self, line: String) {
        if self.open() {
            self.lines.push_back(line);
        }
    }

    /// Writes all that waits and flushes it. Safe to drop and call again: what was not taken
    /// still waits.
    pub(crate) async fn write(&mut self) -> io::Result<()> {
        poll_fn(|context| {
            // The cut ends the connection by its own wake-up; until then nothing goes out.
            if self.cut() {
                return Poll::Pending;
            }
            let written = self.poll_write(context);
            self.stalled = written.is_pending();
            written
        })
        .await
    }

    fn poll_write(&mut self, context: &mut Context<'_>) -> Poll<io::Result<()>> {
        let Some(sink) = self.sink.as_mut() else {
            return Poll::Ready(Ok(()));
        };
        let mut sink = Pin::new(sink);
        while !self.lines.is_empty() {
            ready!(sink.as_mut().poll_ready(context))?;
            if let Some(line) = self.lines.pop_front() {
                self.flushed = false;
                sink.as_mut().start_send(line)?;
                self.gate.passed();
            }
        }
        ready!(sink.poll_flush(context))?;
        self.flushed = true;
        Poll::Ready(Ok(()))
    }

    /// The peer takes nothing more: what waited is dropped, and so is its transport.
    pub(crate) fn give_up(&mut self) {
        self.sink = None;
        self.lines.clear();
        self.flushed = true;
    }

    /// Closes the transport as it closes itself (a revoked device's WebSocket says `4403`), until
    /// the shell cuts the connection. One that stopped taking bytes says nothing more and is let
    /// go as it is.
    pub(crate) async fn close(&mut self) {
        let Some(sink) = self.sink.as_mut().filter(|_| !self.stalled) else {
            return;
        };
        let cut = self.gate.is_cut();
        tokio::select! {
            // A peer that closed first has nobody left to be told.
            _gone = sink.close() => {}
            () = self.gate.cut_off(), if !cut => {}
        }
    }
}
