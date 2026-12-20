//! What the next record carries (`docs/channels.md`, "Order", "Records"): the control frames
//! first, in the order they were asked; then data, every interactive channel's before any bulk
//! one's, one `DATA` frame per channel in turn, each no larger than the channel's credit, 16 KiB
//! and the room left; a channel's `END` once all it was given is out. A record holds what is
//! ready and is never held back to fill.

use crate::frame::{Frame, HEADER};
use crate::session::{Class, Session};
use crate::{ChannelId, DATA_MOST, RECORD_PLAINTEXT};

impl Session {
    /// The plaintext of the next record to seal and send; none when nothing is ready.
    pub fn next_record(&mut self) -> Option<Vec<u8>> {
        let mut out = Vec::new();
        while let Some(frame) = self.control.front() {
            if out.len() + frame.len() > RECORD_PLAINTEXT {
                break;
            }
            if let Some(frame) = self.control.pop_front() {
                out.extend_from_slice(&frame);
            }
        }
        for class in [Class::Interactive, Class::Bulk] {
            while RECORD_PLAINTEXT - out.len() > HEADER {
                let Some(id) = self.next_ready(class) else {
                    break;
                };
                self.send_some(id, &mut out);
            }
        }
        (!out.is_empty()).then_some(out)
    }

    /// Whether a record would carry anything now.
    #[must_use]
    pub fn has_output(&self) -> bool {
        !self.control.is_empty() || self.channels.values().any(ready)
    }

    /// The channel of `class` whose turn it is: the first ready one after the last served.
    fn next_ready(&self, class: Class) -> Option<ChannelId> {
        let after = self.turn[class as usize];
        let fits = |(id, channel): (&ChannelId, &crate::session::Channel)| {
            (channel.class == class && ready(channel)).then_some(*id)
        };
        self.channels
            .range(after.saturating_add(1)..)
            .find_map(fits)
            .or_else(|| self.channels.range(..=after).find_map(fits))
    }

    /// One `DATA` frame of channel `id` into `out`, and its `END` when nothing is left to send.
    fn send_some(&mut self, id: ChannelId, out: &mut Vec<u8>) {
        let Some(channel) = self.channels.get_mut(&id) else {
            return;
        };
        self.turn[channel.class as usize] = id;
        let room = RECORD_PLAINTEXT - out.len() - HEADER;
        let credit = usize::try_from(channel.send.credit).unwrap_or(usize::MAX);
        let take = channel
            .send
            .pending
            .len()
            .min(credit)
            .min(DATA_MOST)
            .min(room);
        if take > 0 {
            let bytes: Vec<u8> = channel.send.pending.drain(..take).collect();
            if (Frame::Data { id, bytes: &bytes }).write(out).is_ok() {
                channel.send.credit -= u64::try_from(take).unwrap_or(0);
            }
        }
        let room = RECORD_PLAINTEXT - out.len();
        if channel.send.ending && channel.send.pending.is_empty() && room >= HEADER {
            if (Frame::End { id }).write(out).is_ok() {
                channel.send.ended = true;
            }
            if channel.closed() {
                self.channels.remove(&id);
            }
        }
    }
}

/// Whether a channel has something to send now: data it has credit for, or its `END`.
fn ready(channel: &crate::session::Channel) -> bool {
    let send = &channel.send;
    !send.ended
        && ((!send.pending.is_empty() && send.credit > 0)
            || (send.ending && send.pending.is_empty()))
}
