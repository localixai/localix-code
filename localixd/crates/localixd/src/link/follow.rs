//! The keeper following the token it dials with (`super::keeper`): the account's relay token,
//! given only while remote access is on (`crate::remote`), starts a link, a refresh changes the
//! token the next dial carries and dials a link that waits after the relay refused the last one,
//! and none stops it. What the link is doing is published in the words a screen says
//! (`LinkState`: connected, connecting, offline), from what happened to the link alone.

use std::collections::BTreeMap;
use std::sync::Arc;

use localixd_account::secrets::Secret;
use localixd_contracts::ext::remote::LinkState;
use localixd_core::{Level, Log};
use localixd_link::{Input, Link, Settings};

use super::files;
use super::keeper::{Current, Keeper};
use super::stream::Order;

impl Keeper {
    /// Follows the account's token: a refresh is the token the next dial carries (a link a newer
    /// one replaced stays so), and is said on the link that is up, which the relay holds to it
    /// (`{"auth": …}`); a sign-in starts a link; a sign-out stops it.
    pub(super) async fn follow(&mut self, token: Option<Secret>) {
        match (token, self.current.as_mut()) {
            (Some(token), Some(current)) => {
                current.token = token.expose().into();
                self.say(localixd_trust::relay::auth_frame(token.expose()));
                // A link that waits after the relay refused the last token dials with this one.
                self.step(Input::Token).await;
            }
            (Some(token), None) => self.begin(token.expose().into()).await,
            (None, Some(_)) => {
                self.stop_current().await;
                if let Some(at) = files::wall() {
                    self.status.linked(None, at);
                    self.write_status().await;
                }
                self.log
                    .write(&Log::new(Level::Info, "link.changed").with("link", "off"));
            }
            (None, None) => {}
        }
        self.publish_state();
    }

    /// Starts a link with `token`.
    async fn begin(&mut self, token: Arc<str>) {
        let origin = self.relay.address();
        if let Some(at) = files::wall() {
            self.status.linked(Some(&origin), at);
            self.write_status().await;
        }
        self.log
            .write(&Log::new(Level::Info, "link.changed").with("link", files::host_of(&origin)));
        self.generation = self.generation.wrapping_add(1);
        let settings = Settings::new(self.relay.clone(), self.seed ^ self.generation);
        let mut link = Link::new(settings);
        let mut out = Vec::with_capacity(2);
        link.start(self.now(), &mut out);
        self.current = Some(Current {
            generation: self.generation,
            link,
            identity: Arc::clone(&self.identity),
            admission: self.admission.clone(),
            token,
            controls: BTreeMap::new(),
            says: BTreeMap::new(),
            streams: BTreeMap::new(),
            unmarked: false,
        });
        self.carry(out).await;
    }

    /// Stops the link that runs: no more dials, its socket dropped, its streams closed.
    pub(super) async fn stop_current(&mut self) {
        self.step(Input::Stop).await;
        if let Some(current) = self.current.take() {
            for (_, control) in current.controls {
                control.abort();
            }
            for (_, orders) in current.streams {
                let _ended = orders.send(Order::Close).await;
            }
        }
    }

    /// Publishes what the link is doing, when it changed: connected while it is up (but up
    /// behind a relay that never says whose a stream is, when this machine admits by account);
    /// offline with no link, one a newer link replaced, or one that waits for a fresh token;
    /// connecting else.
    pub(super) fn publish_state(&self) {
        let Some(state) = &self.state else {
            return;
        };
        let by_account = self.admits == localixd_contracts::relay::Admission::Account;
        let unmarked = self
            .current
            .as_ref()
            .is_some_and(|current| current.unmarked);
        let now = match self.current.as_ref().map(|current| &current.link) {
            None => LinkState::Offline,
            Some(link) if link.is_up() && by_account && unmarked => LinkState::AccountUnsupported,
            Some(link) if link.is_up() => LinkState::Connected,
            Some(link) if link.is_replaced() || link.waits_for_token() || link.is_stopped() => {
                LinkState::Offline
            }
            Some(_) => LinkState::Connecting,
        };
        state.send_if_modified(|told| std::mem::replace(told, now) != now);
    }

    /// Says the relay refused the token the link holds now, so the account renews it at once.
    pub(super) fn renew(&self) {
        if let (Some(renew), Some(current)) = (&self.renew, &self.current) {
            renew.refused(&current.token);
        }
    }
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken run is the test's failure"
)]
mod tests;
