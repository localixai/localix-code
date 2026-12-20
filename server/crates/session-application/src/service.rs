//! The service: its ports, its settings, the tokens it holds in memory for each session (never
//! stored), the back-channel's recent `jti`s, and the session a cookie names: an ended one is
//! deleted when met, a live one is marked used.

use crate::ports::{
    Clock, Digests, NoEvents, Randomness, Revoked, Sealer, SessionEvents, SessionStore, StoreDown,
};
use crate::tokens::Held;
use crate::upstream::{Issuer, Relay};
use session_domain::{Life, Seconds, Session, SessionId, Sub, Timestamp};
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, PoisonError};

/// The adapters the use cases run on.
#[derive(Clone)]
pub struct Ports {
    /// The wall clock.
    pub clock: Arc<dyn Clock>,
    /// Randomness.
    pub random: Arc<dyn Randomness>,
    /// SHA-256.
    pub digests: Arc<dyn Digests>,
    /// The refresh tokens' sealing.
    pub sealer: Arc<dyn Sealer>,
    /// Flows and sessions.
    pub store: Arc<dyn SessionStore>,
    /// The issuer.
    pub issuer: Arc<dyn Issuer>,
    /// The relay.
    pub relay: Arc<dyn Relay>,
}

/// What the configuration says (docs/SESSION.md, "Configuration").
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Settings {
    /// The issuer, as its tokens name it.
    pub issuer: String,
    /// This service's client there.
    pub client: String,
    /// The relay's address: the resource of its token.
    pub relay: String,
    /// How long a flow lives.
    pub flow: Seconds,
    /// How long a session lives.
    pub life: Life,
    /// How old a kept profile may be before UserInfo is asked again.
    pub profile: Seconds,
    /// How long a refresh lease is held before another worker may take it over: longer than
    /// the issuer's deadline, so a live exchange is never taken over.
    pub lease: Seconds,
}

/// Why a page's request is not answered as asked.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// No session: `401 signed_out`.
    SignedOut,
    /// The store, the issuer or the relay did not answer: `503 unavailable`.
    Unavailable,
    /// The relay refused: `502 relay`.
    Relay,
    /// The relay does not hold the machine: `403 untrusted`.
    Untrusted,
    /// The relay will not take a computer off while its link is held: `409 linked`.
    Linked,
}

impl From<StoreDown> for Refusal {
    fn from(_: StoreDown) -> Self {
        Self::Unavailable
    }
}

/// The shortest gap between two `touch` writes for one session, to avoid write amplification on
/// every read while still keeping idle expiry accurate.
const TOUCH_INTERVAL: Seconds = Seconds::new(60);

/// The session service.
pub struct SessionService {
    pub(crate) ports: Ports,
    pub(crate) settings: Settings,
    pub(crate) lease_owner: String,
    pub(crate) events: Arc<dyn SessionEvents>,
    pub(crate) held: Mutex<BTreeMap<(SessionId, crate::Audience), Held>>,
}

impl SessionService {
    /// The service over `ports` with `settings`.
    #[must_use]
    pub fn new(ports: Ports, settings: Settings) -> Self {
        let lease_owner = ports.random.session_id().as_str().to_owned();
        Self {
            ports,
            settings,
            lease_owner,
            events: Arc::new(NoEvents),
            held: Mutex::new(BTreeMap::new()),
        }
    }

    /// Attaches a revocation hook (for example, an in-process relay) called when sessions end.
    #[must_use]
    pub fn with_events(mut self, events: Arc<dyn SessionEvents>) -> Self {
        self.events = events;
        self
    }

    /// The settings.
    #[must_use]
    pub const fn settings(&self) -> &Settings {
        &self.settings
    }

    /// Now, on the service's clock.
    #[must_use]
    pub fn now(&self) -> Timestamp {
        self.ports.clock.now()
    }

    /// The live session of the cookie `secret`, marked used now; an ended one is forgotten.
    ///
    /// # Errors
    /// `StoreDown` when the store could not answer.
    pub async fn current(&self, secret: Option<&str>) -> Result<Option<Session>, StoreDown> {
        let Some(secret) = secret else {
            return Ok(None);
        };
        let digest = self.ports.digests.digest(secret);
        let Some(mut session) = self.ports.store.session(digest).await? else {
            return Ok(None);
        };
        let now = self.now();
        if !session.is_live(now, self.settings.life) {
            self.forget(&session.id).await?;
            return Ok(None);
        }
        let gap = TOUCH_INTERVAL.min(Seconds::new(self.settings.life.idle.secs() / 2));
        if session.used.until(now) >= gap {
            self.ports.store.touch(&session.id, now).await?;
            session.used = now;
        }
        Ok(Some(session))
    }

    /// The account of the cookie `secret`'s session, read alone: nothing is marked or forgotten.
    /// Where a page's request belongs in a server of several processes; the owner then reads
    /// the session as usual.
    pub async fn account_of(&self, secret: Option<&str>) -> Option<Sub> {
        let digest = self.ports.digests.digest(secret?);
        let session = self.ports.store.session(digest).await.ok()??;
        Some(session.account.sub)
    }

    /// The seconds the cookie of `session` has left now.
    #[must_use]
    pub fn left(&self, session: &Session) -> Seconds {
        session.left(self.now(), self.settings.life)
    }

    /// Forgets the session `id`, drops tokens held for it, and notifies revocation listeners.
    pub(crate) async fn forget(&self, id: &SessionId) -> Result<(), StoreDown> {
        self.drop_held(core::slice::from_ref(id));
        if let Some(revoked) = self.ports.store.end(id).await? {
            self.events.revoked(core::slice::from_ref(&revoked));
        }
        Ok(())
    }

    /// Drops held tokens for `revoked` sessions and notifies listeners.
    pub(crate) fn drop_and_notify(&self, revoked: &[Revoked]) {
        self.evict(revoked);
        if !revoked.is_empty() {
            self.events.revoked(revoked);
        }
    }

    /// Lets the tokens held for the `revoked` sessions go: what another process ended, told by
    /// the store's notice, is forgotten here too.
    pub fn evict(&self, revoked: &[Revoked]) {
        let ids: Vec<SessionId> = revoked.iter().map(|r| r.id.clone()).collect();
        self.drop_held(&ids);
    }

    /// Lets the tokens held for `ids` go.
    pub(crate) fn drop_held(&self, ids: &[SessionId]) {
        let mut held = self.held.lock().unwrap_or_else(PoisonError::into_inner);
        held.retain(|(id, _), _| !ids.contains(id));
    }
}
