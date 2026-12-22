//! The faults a case makes the relay show the daemon: silence, a half-closed link, a close with a
//! code of its choosing, a restart's notice. The front does them on the sockets open now
//! ([`super::front::Cmd`]); sockets dialled later are served as before.

use super::Relay;
use super::front::{Cmd, Kind};

impl Relay {
    /// Every socket open now goes quiet: no pings, nothing read or answered, the TCP connection
    /// kept (no FIN). Sockets dialled later are served as before.
    pub fn go_silent(&self) {
        self.command(|_| true, || Cmd::Silent);
    }

    /// As [`Relay::go_silent`], for the sockets `device` proved itself on alone: what the relay
    /// tells it from now on is lost.
    pub fn go_silent_for(&self, device: &str) {
        self.handle.block_on(async {
            let state = self.front.state().await;
            for (id, open) in &state.open {
                if state.who(*id).is_some_and(|(_, known)| known == device) {
                    let _told = open.tx.try_send(Cmd::Silent);
                }
            }
        });
    }

    /// Every open link's TCP write side shut (a FIN) with no close frame.
    pub fn half_close(&self) {
        self.command(|kind| *kind == Kind::Link, || Cmd::HalfClose);
    }

    /// Every open link closed with `code`.
    pub fn close_link(&self, code: u16) {
        self.command(|kind| *kind == Kind::Link, || Cmd::Close(code));
    }

    /// Every socket open now closed with `code`: links, streams and pages alike, as a relay that
    /// went down for a moment. Sockets dialled later are served as before.
    pub fn close_all(&self, code: u16) {
        self.command(|_| true, || Cmd::Close(code));
    }

    /// The relay restarts: `{"restarting":{"inMs":in_ms}}` on every open link, then 1012.
    pub fn restart(&self, in_ms: u64) {
        self.command(|kind| *kind == Kind::Link, || Cmd::Restart(in_ms));
    }

    /// Sends what `cmd` makes to every open socket whose kind is `which`.
    fn command(&self, which: impl Fn(&Kind) -> bool, cmd: impl Fn() -> Cmd) {
        self.handle.block_on(async {
            let state = self.front.state().await;
            for open in state.open.values().filter(|open| which(&open.kind)) {
                let _told = open.tx.try_send(cmd());
            }
        });
    }
}
