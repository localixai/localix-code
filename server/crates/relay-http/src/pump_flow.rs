//! A direction's own state and what it does with each read (`pump_io.rs`; docs/RELAY.md,
//! "Streams", "Liveness", "Limits"): its end's liveness, byte budget and throttle, the one timer
//! armed for the earliest of its moments, and the judging of each read: a binary frame fed to the
//! other socket (a batch of what is ready, one flush), a ping that wants its pong flushed, a text
//! frame or a close that ends the stream with its code.
//!
//! The timer is the direction's one wait for a known moment (AGENTS.md R15), kept armed across
//! frames: a timer made for each frame took the runtime's timer lock per frame, which bound the
//! relay on small frames (docs/CAPACITY.md).

use crate::pump::{Bye, Ends, ends};
use crate::pump_io::{Poke, Stopped, Woke, bounded};
use crate::relay::{LinkCmd, Relay};
use crate::socket::{Ws, instant};
use futures_util::stream::{SplitSink, SplitStream};
use futures_util::{SinkExt as _, StreamExt as _};
use relay_domain::{Bucket, Close, DeviceId, Due, Liveness, Moment, Pace, Passed};
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::task::Poll;
use std::time::Duration;
use tokio::time::Sleep;
use tokio_tungstenite::tungstenite::error::{CapacityError, Error};
use tokio_tungstenite::tungstenite::{Bytes, Message};

/// The most frames read and fed in one go before the direction looks at its stop and timer again.
const BATCH: usize = 64;

/// Everything of a direction but its end's fate, which its kept wait holds.
pub(crate) struct Flow<'a> {
    pub(crate) relay: &'a Relay,
    pub(crate) device: DeviceId,
    pub(crate) live: Liveness,
    pub(crate) bucket: Arc<Mutex<Bucket>>,
    pub(crate) paused: Option<Moment>,
    pub(crate) is_a: bool,
    /// This end's requests to the other direction.
    pub(crate) raise: &'a Poke,
    pub(crate) timer: Pin<Box<Sleep>>,
    pub(crate) armed: Option<Moment>,
    pub(crate) within: Duration,
}

/// What one read comes to.
enum Step {
    Forward(Bytes),
    Heard,
    Flush,
    End(Box<Ends>),
}

impl Step {
    fn end(why: Ends) -> Self {
        Self::End(Box::new(why))
    }
}

impl<'a> Flow<'a> {
    /// A direction's state for its end (`device`, its liveness, its bucket, whether it is the
    /// client's), asking `raise` of the other direction, its writes bounded by `within`.
    pub(crate) fn new(
        relay: &'a Relay,
        (device, live, bucket, is_a): (DeviceId, Liveness, Arc<Mutex<Bucket>>, bool),
        raise: &'a Poke,
        within: Duration,
    ) -> Self {
        // Not armed until the first `arm`, which sets its moment.
        let now = instant(relay.ticks.as_ref(), relay.ticks.now());
        Self {
            relay,
            device,
            live,
            bucket,
            paused: None,
            is_a,
            raise,
            timer: Box::pin(tokio::time::sleep_until(now)),
            armed: None,
            within,
        }
    }

    pub(crate) const fn order(&self, from: Bye, to: Bye) -> Ends {
        if self.is_a { (from, to) } else { (to, from) }
    }

    /// Arms the timer for the earliest moment, unless it is armed sooner already.
    pub(crate) fn arm(&mut self, due: Option<Moment>) {
        let mut next = self.live.next_due();
        for moment in [self.paused, due].into_iter().flatten() {
            next = next.min(moment);
        }
        if self.armed.is_none_or(|armed| next < armed) {
            let at = instant(self.relay.ticks.as_ref(), next);
            self.timer.as_mut().reset(at);
            self.armed = Some(next);
        }
    }

    /// What the timer found due: the throttle's end, the deadline, a ping, the silence.
    pub(crate) fn on_due(&mut self, due: Option<Moment>) -> Option<Woke> {
        let now = self.relay.ticks.now();
        if self.paused.is_some_and(|p| p.has_passed(now)) {
            self.paused = None;
        }
        if due.is_some_and(|d| d.has_passed(now)) {
            return Some(Woke::Deadline);
        }
        match self.live.due(now) {
            Some(Due::Ping) => {
                self.raise.ping();
                None
            }
            Some(Due::Silent) => {
                let why = ends(Close::Silent, Close::Silent);
                Some(Woke::End(Box::new(why)))
            }
            None => None,
        }
    }

    /// Takes `first` and whatever else is read already, up to [`BATCH`], feeding the binary
    /// frames to `to` and flushing once; why the stream ends, if it does.
    pub(crate) async fn batch(
        &mut self,
        first: Option<Result<Message, Error>>,
        from: &mut SplitStream<Ws>,
        to: &mut SplitSink<Ws, Message>,
        writing: &mut Stopped,
    ) -> Option<Ends> {
        let (mut next, mut fed, mut ended) = (Some(first), false, None);
        for taken in 1..=BATCH {
            let Some(read) = next.take() else { break };
            match self.judge(read) {
                Step::Forward(data) => {
                    let length = data.len();
                    if !bounded(to.feed(Message::Binary(data)), self.within, writing).await {
                        return Some(ends(Close::Normal, Close::Normal));
                    }
                    self.relay.metrics.carried(length);
                    fed = true;
                }
                Step::Heard => {}
                Step::Flush => self.raise.flush(),
                Step::End(why) => {
                    ended = Some(*why);
                    break;
                }
            }
            // A frame read is a frame carried: none is taken past the last this go will judge, or
            // it would be lost and the next would not open at the far end.
            if self.paused.is_some() || taken == BATCH {
                break;
            }
            next = ready(from).await;
        }
        if fed && !bounded(to.flush(), self.within, writing).await {
            return Some(ends(Close::Normal, Close::Normal));
        }
        ended
    }

    /// What one read comes to (docs/RELAY.md, "Streams", "Close codes"), the byte budget paid.
    fn judge(&mut self, read: Option<Result<Message, Error>>) -> Step {
        let now = self.relay.ticks.now();
        match read {
            Some(Ok(Message::Binary(data))) => {
                self.live.heard(now);
                self.pace(data.len());
                Step::Forward(data)
            }
            Some(Ok(Message::Text(_))) => {
                Step::end(self.order(Bye::Relay(Close::BinaryOnly), Bye::Relay(Close::Normal)))
            }
            Some(Ok(Message::Close(Some(frame))))
                if let Some(passed) = Passed::new(u16::from(frame.code), &frame.reason) =>
            {
                Step::end(self.order(Bye::Relay(Close::Normal), Bye::Passed(passed)))
            }
            Some(Ok(Message::Ping(_))) => {
                self.live.heard(now);
                Step::Flush
            }
            Some(Ok(Message::Pong(_) | Message::Frame(_))) => {
                self.live.heard(now);
                Step::Heard
            }
            Some(Err(Error::Capacity(CapacityError::MessageTooLong { .. }))) => {
                Step::end(self.order(Bye::Relay(Close::TooLarge), Bye::Relay(Close::Normal)))
            }
            Some(Ok(Message::Close(_)) | Err(_)) | None => {
                Step::end(ends(Close::Normal, Close::Normal))
            }
        }
    }

    /// Pays `bytes` from the end's bucket; a debt pauses its reading and, once an episode, tells
    /// its link how long.
    fn pace(&mut self, bytes: usize) {
        let pace = self.relay.presence.pace_bucket(&self.bucket, bytes);
        if let Pace::Wait { span, notice } = pace {
            self.paused = Some(self.relay.ticks.now().after(span));
            if notice && let Some(link) = self.relay.presence.link_of(&self.device) {
                let _told = link.try_send(LinkCmd::Throttled(span));
            }
        }
    }
}

/// The next read the socket holds already, taken without a wait set up; none when it holds none.
async fn ready(from: &mut SplitStream<Ws>) -> Option<Option<Result<Message, Error>>> {
    match std::future::poll_fn(|cx| Poll::Ready(from.poll_next_unpin(cx))).await {
        Poll::Ready(read) => Some(read),
        Poll::Pending => None,
    }
}
