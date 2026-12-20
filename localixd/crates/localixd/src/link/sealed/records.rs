//! Which channel each message goes on: what a record brought the carrier (the `acp` channel
//! opened in a pairing's first record, its messages and end, a port's bytes, a channel to another
//! service), and the core's answers, a terminal's frames on the `terminals` channel and the rest on
//! `acp`.

use localixd_channels::{ChannelId, Class, Delivered};
use localixd_e2e::wire::Close;

use super::conn::message_body;
use super::{ACP, Carrier, Step};

/// How a terminal's frame begins as the SDK writes a notification: `jsonrpc`, then its method.
const TERMINAL_FRAME: &str = r#"{"jsonrpc":"2.0","method":"_ai.localix/terminals/frame""#;

/// Whether `line`, a message the core wrote, is a terminal's frame, which goes on the stream's
/// `terminals` channel.
fn is_terminal_frame(line: &str) -> bool {
    line.starts_with(TERMINAL_FRAME)
}

impl Carrier {
    /// The core's answer, sent as a message of the `acp` channel.
    pub(super) fn answer(&mut self, text: &str) -> Step {
        let Some(acp) = self.conn.as_ref().map(|conn| conn.id) else {
            return Step::Go;
        };
        let id = if is_terminal_frame(text) {
            match self.terminals_channel() {
                Some(id) => id,
                None => return Step::Close(Close::Failed),
            }
        } else {
            acp
        };
        match self.endpoint.send_message(id, text.as_bytes()) {
            Ok(()) => Step::Go,
            Err(_refused) => Step::Close(Close::Failed),
        }
    }

    /// The `terminals` channel, opened at its first frame.
    fn terminals_channel(&mut self) -> Option<ChannelId> {
        if self.terminals.is_none() {
            let opened = self
                .endpoint
                .open(("terminals", b""), Class::Interactive, ACP);
            self.terminals = opened.ok();
        }
        self.terminals
    }

    /// One record's channels: the `acp` channel opened in a pairing's first record, its messages,
    /// its end; anything else refused.
    pub(super) async fn take(&mut self, body: &[u8]) -> Step {
        let Ok(delivered) = self.endpoint.receive(body) else {
            return Step::Close(Close::Protocol);
        };
        for one in delivered {
            if let Step::Over = self.deliver(one).await {
                return Step::Over;
            }
        }
        Step::Go
    }

    async fn deliver(&mut self, delivered: Delivered) -> Step {
        let acp = self.conn.as_ref().map(|conn| conn.id);
        match delivered {
            Delivered::Opened { id, service, .. } if service == "acp" && self.grant.is_some() => {
                let Ok(early) = self.endpoint.accept(id, (b"", Class::Interactive), ACP) else {
                    return Step::Go;
                };
                self.inbound
                    .extend(early.into_iter().filter_map(message_body));
                // The mailbox gone: the daemon is ending, and the stream with it.
                if !self.connect(id).await {
                    return Step::Over;
                }
            }
            Delivered::Opened {
                id,
                service,
                params,
            } => self.open_service(id, &service, &params),
            Delivered::Bytes { id, bytes } if self.ports.holds(id) => self.port_bytes(id, bytes),
            Delivered::Ended { id } if self.ports.holds(id) => self.ports.ended(id),
            Delivered::Closed { id, .. } if self.ports.holds(id) => self.ports.closed(id),
            Delivered::Message { id, body } if Some(id) == acp => self.inbound.push_back(body),
            Delivered::Ended { id } | Delivered::Closed { id, .. } if Some(id) == acp => {
                if let Some(conn) = self.conn.as_mut() {
                    conn.to_core = None;
                }
            }
            Delivered::Message { .. }
            | Delivered::Ended { .. }
            | Delivered::Closed { .. }
            | Delivered::Accepted { .. }
            | Delivered::Bytes { .. }
            | Delivered::GoAway
            | Delivered::Pong(_) => {}
        }
        Step::Go
    }
}

#[cfg(test)]
mod tests {
    use super::is_terminal_frame;

    #[test]
    fn only_a_terminals_frame_notification_goes_on_the_terminals_channel() {
        let frame = r#"{"jsonrpc":"2.0","method":"_ai.localix/terminals/frame","params":{}}"#;
        assert!(is_terminal_frame(frame));
        let answer =
            r#"{"jsonrpc":"2.0","id":3,"result":{"method":"_ai.localix/terminals/frame"}}"#;
        assert!(!is_terminal_frame(answer), "an answer that mentions it");
        let other = r#"{"jsonrpc":"2.0","method":"session/update","params":{}}"#;
        assert!(!is_terminal_frame(other));
        assert!(!is_terminal_frame("{}"));
    }
}
