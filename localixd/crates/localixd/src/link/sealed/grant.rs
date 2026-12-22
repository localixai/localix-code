//! The device's grant as access's files say it now, asked of the keeper: what the late opening of
//! a stream's `acp` channel and a port's open are decided by (S1).

use localixd_channels::{ChannelId, Class, Delivered};

use super::ports::may_open_ports;
use super::{ACP, Carrier, Step};
use crate::link::Ask;
use crate::link::answer::ask;

impl Carrier {
    /// The device opened the `acp` channel its handshake had not (a pairing's first record): the
    /// connection is made on the device's grant as it is now, never as it was when the device
    /// paired, since the shell knew of no connection to close or narrow in between.
    pub(super) async fn open_acp(&mut self, id: ChannelId) -> Step {
        let Ok(early) = self.endpoint.accept(id, (b"", Class::Interactive), ACP) else {
            return Step::Go;
        };
        let messages = early.into_iter().filter_map(Delivered::into_message);
        self.inbound.extend(messages);
        let device = self.device.clone();
        match ask(&self.keeper, |reply| Ask::Grant { device, reply }).await {
            Some(Some(grant)) => {
                if !may_open_ports(&grant) {
                    self.close_ports();
                }
                self.grant = Some(grant);
            }
            Some(None) => return Step::Revoked,
            None => return Step::Over,
        }
        // The mailbox gone: the daemon is ending, and the stream with it.
        if self.connect(id).await {
            Step::Go
        } else {
            Step::Over
        }
    }
}
