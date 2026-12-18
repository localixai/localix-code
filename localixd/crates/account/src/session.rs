//! A kept sign-in and its end. The access token lives in memory and is refreshed 60 s before it
//! ends (RFC 6749 section 6); when the issuer refuses the refresh token (`invalid_grant`) the
//! account needs a login, kept apart from a sign-out, which is the person's own. A sign-out
//! forgets the sign-in here first, then asks the issuer to revoke the refresh token (RFC 7009),
//! and says whether it did: a sign-out never waits on the network (`sign_out.rs`). After each
//! refresh the account's profile is read again (`profile.rs`). The relay's token, a second access
//! token of the same refresh token, is `relay.rs`'s.

use std::time::Duration;

use localixd_contracts::ext::account::{CLIENT_ID, LocalixAccount, NeedsLoginReason};
use localixd_contracts::time::Now;

use crate::dpop::DpopKey;
use crate::io::{Effect, HttpId, Response};
use crate::machine::{Account, State};
use crate::oidc::{self, TokenAnswer, Tokens};
use crate::relay::Relay;
use crate::secrets::Secret;
use crate::stored::Stored;

/// How long before the access token ends it is refreshed.
const EARLY_MS: u64 = 60_000;

/// Minimum delay before renewing a freshly issued access token (guards against zero/tiny
/// `expires_in` triggering a tight refresh loop, S6).
const MIN_REFRESH_MS: u64 = 10_000;

/// How long an access token lasts when the issuer does not say.
const UNSAID_MS: u64 = 3_600_000;

/// The first wait after a refresh failed for the network or the issuer's own trouble; it
/// doubles up to [`RETRY_MOST_MS`].
const RETRY_FIRST_MS: u64 = 5_000;
const RETRY_MOST_MS: u64 = 300_000;

/// What a session reports when the issuer rejects its DPoP proof (e.g. a clock skew past 60 s).
pub(crate) const DPOP_REFUSED: &str = "the issuer refused the proof of this computer's key";

/// Where the refresh stands.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Refresh {
    /// Due at that moment.
    At(Now),
    /// Reading the discovery document first.
    Discovering(HttpId),
    /// Asked.
    Asking(HttpId),
}

/// A sign-in kept.
#[derive(Debug)]
pub(crate) struct Session {
    pub(crate) account: LocalixAccount,
    pub(crate) refresh: Secret,
    /// The DPoP key the grant is bound to: every refresh and UserInfo request proves it.
    pub(crate) key: DpopKey,
    /// The access token, once refreshed; later phases send it.
    access: Option<Secret>,
    step: Refresh,
    /// Wall-clock deadline (Unix ms) when the access token should be renewed, so system sleep
    /// past expiry triggers an immediate refresh on wake even though monotonic `Now` paused.
    refresh_wall_ms: Option<u64>,
    failures: u32,
    /// The UserInfo request in flight, asked after each refresh (`profile.rs`).
    pub(crate) profiling: Option<HttpId>,
    /// Why the account's profile could not be read the last time it was asked; the snapshot's
    /// problem while it lasts.
    pub(crate) unread: Option<String>,
    /// The relay's token, when a relay is set.
    pub(crate) relay: Option<Relay>,
    /// The picture's address fetched last in this run (`picture.rs`): a profile that names the
    /// same one again fetches nothing; a daemon started anew fetches it once.
    pub(crate) picture_from: Option<String>,
    /// The picture's fetch in flight.
    pub(crate) picturing: Option<HttpId>,
}

impl Session {
    /// A sign-in read from `account.json`: refreshed at once, then the relay's token.
    pub(crate) fn kept(
        account: LocalixAccount,
        (refresh, key): (Secret, DpopKey),
        relay: Option<&str>,
        now: Now,
    ) -> Self {
        Self {
            account,
            refresh,
            key,
            access: None,
            step: Refresh::At(now),
            refresh_wall_ms: None,
            failures: 0,
            profiling: None,
            unread: None,
            relay: relay.map(|origin| Relay::new(origin.to_owned(), now)),
            picture_from: None,
            picturing: None,
        }
    }

    /// A sign-in just made; `unread` is why its profile could not be read, if it could not.
    /// The relay's token is asked at once.
    pub(crate) fn fresh(
        (account, refresh, key): (LocalixAccount, Secret, DpopKey),
        tokens: &Tokens,
        (unread, relay): (Option<String>, Option<&str>),
        (now, wall_ms): (Now, u64),
    ) -> Self {
        let delay = refresh_delay(tokens);
        let delay_ms = u64::try_from(delay.as_millis()).unwrap_or(u64::MAX);
        Self {
            account,
            refresh,
            key,
            access: Some(tokens.access.clone()),
            step: Refresh::At(now.after(delay)),
            refresh_wall_ms: Some(wall_ms.saturating_add(delay_ms)),
            failures: 0,
            profiling: None,
            unread,
            relay: relay.map(|origin| Relay::new(origin.to_owned(), now)),
            picture_from: None,
            picturing: None,
        }
    }

    /// Pulls any scheduled refresh forward to `now` when the wall clock has jumped past its
    /// deadline (for example after system sleep while monotonic `Now` paused).
    pub(crate) fn sync_wall(&mut self, now: Now, wall_ms: u64) {
        if self.refresh_wall_ms.is_some_and(|due| wall_ms >= due)
            && matches!(self.step, Refresh::At(_))
        {
            self.step = Refresh::At(now);
            self.refresh_wall_ms = None;
        }
        if let Some(relay) = &mut self.relay {
            relay.sync_wall(now, wall_ms);
        }
    }

    pub(crate) fn waits(&self, id: HttpId) -> bool {
        matches!(self.step, Refresh::Discovering(waits) | Refresh::Asking(waits) if waits == id)
    }

    /// Whether the relay's refresh is the request `id`.
    pub(crate) fn relay_waits(&self, id: HttpId) -> bool {
        self.relay.as_ref().is_some_and(|relay| relay.waits(id))
    }

    /// Whether no refresh is in flight: the one refresh token is spent by one request at a time.
    pub(crate) const fn quiet(&self) -> bool {
        let relay = match &self.relay {
            Some(relay) => relay.step,
            None => self.step,
        };
        matches!((self.step, relay), (Refresh::At(_), Refresh::At(_)))
    }

    /// The earlier of the two refreshes' due moments, none while one is in flight.
    pub(crate) fn next_due(&self) -> Option<Now> {
        let Refresh::At(own) = self.step else {
            return None;
        };
        match self.relay.as_ref().map(|relay| relay.step) {
            None => Some(own),
            Some(Refresh::At(relay)) => Some(own.min(relay)),
            Some(Refresh::Discovering(_) | Refresh::Asking(_)) => None,
        }
    }

    /// The access token, once one is held.
    pub(crate) const fn access(&self) -> Option<&Secret> {
        self.access.as_ref()
    }
}

/// How long a refresh waits again after `failures` failed ones: 5 s, doubling to 300 s.
pub(crate) fn retry_after(failures: u32) -> Duration {
    let wait = RETRY_FIRST_MS
        .saturating_mul(1 << failures.min(6))
        .min(RETRY_MOST_MS);
    Duration::from_millis(wait)
}

/// How long after issue an access token of `tokens` is renewed.
pub(crate) fn refresh_delay(tokens: &Tokens) -> Duration {
    let lasts = tokens
        .expires_in
        .map_or(UNSAID_MS, |seconds| seconds.saturating_mul(1000));
    Duration::from_millis(lasts.saturating_sub(EARLY_MS).max(MIN_REFRESH_MS))
}

impl Account {
    pub(crate) fn session_due(&mut self, now: Now, out: &mut Vec<Effect>) {
        let due = matches!(&self.state, State::In(session)
            if session.quiet() && matches!(session.step, Refresh::At(at) if at <= now));
        if !due {
            return self.relay_due(now, out);
        }
        let step = match self.discovery_or_ask(out) {
            Ok(discovery) => Refresh::Asking(self.ask_refresh(&discovery.token, out)),
            Err(id) => Refresh::Discovering(id),
        };
        if let State::In(session) = &mut self.state {
            session.step = step;
        }
    }

    fn ask_refresh(&mut self, token_endpoint: &str, out: &mut Vec<Effect>) -> HttpId {
        let State::In(session) = &self.state else {
            return HttpId(0);
        };
        let (refresh, key) = (session.refresh.expose().to_owned(), session.key.clone());
        let pairs = [
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh.as_str()),
            ("client_id", CLIENT_ID),
        ];
        self.post_proven(token_endpoint, &pairs, &key, out)
    }

    pub(crate) fn session_answered(
        &mut self,
        now: Now,
        answer: Result<Response, String>,
        out: &mut Vec<Effect>,
    ) {
        let State::In(session) = &self.state else {
            return;
        };
        let step = session.step;
        let outcome = match step {
            Refresh::Discovering(_) => match self.discovered(answer) {
                Ok(discovery) => {
                    let id = self.ask_refresh(&discovery.token, out);
                    return self.with_session(|session| session.step = Refresh::Asking(id));
                }
                Err(words) => TokenAnswer::Broken(words),
            },
            Refresh::Asking(_) => answer
                .as_ref()
                .map_or_else(|e| TokenAnswer::Broken(e.clone()), oidc::token_answer),
            Refresh::At(_) => return,
        };
        match outcome {
            TokenAnswer::Tokens(tokens) => self.refreshed(now, &tokens, out),
            TokenAnswer::Refused { error, .. } if error == "invalid_grant" => {
                self.refresh_refused(out);
            }
            TokenAnswer::Refused { error, .. } | TokenAnswer::Broken(error) => {
                self.with_session(|session| {
                    // A refused proof of the key is said, not only retried: the person sees why
                    // the sign-in stopped renewing.
                    if error == "invalid_dpop_proof" {
                        session.unread = Some(DPOP_REFUSED.to_owned());
                    }
                    session.step = Refresh::At(now.after(retry_after(session.failures)));
                    session.refresh_wall_ms = None;
                    session.failures = session.failures.saturating_add(1);
                });
            }
        }
    }

    /// The issuer refused the refresh token: the sign-in is over, and the account needs a login.
    pub(crate) fn refresh_refused(&mut self, out: &mut Vec<Effect>) {
        let had = std::mem::replace(
            &mut self.state,
            State::Out {
                needs: None,
                attempt: None,
            },
        );
        let State::In(Session { account, .. }) = had else {
            return;
        };
        out.push(Effect::Save(Some(Stored::new(&account, None))));
        self.state = State::Out {
            needs: Some((account, NeedsLoginReason::RefreshRefused)),
            attempt: None,
        };
    }

    fn refreshed(&mut self, now: Now, tokens: &Tokens, out: &mut Vec<Effect>) {
        let mut rotated = None;
        let delay = refresh_delay(tokens);
        let delay_ms = u64::try_from(delay.as_millis()).unwrap_or(u64::MAX);
        let wall_due = self.unix_ms(now).saturating_add(delay_ms);
        self.with_session(|session| {
            if let Some(refresh) = tokens.refresh.clone().filter(|new| *new != session.refresh) {
                session.refresh = refresh;
                let grant = (&session.refresh, &session.key);
                rotated = Some(Stored::new(&session.account, Some(grant)));
            }
            if session.unread.as_deref() == Some(DPOP_REFUSED) {
                session.unread = None;
            }
            session.access = Some(tokens.access.clone());
            session.failures = 0;
            session.step = Refresh::At(now.after(delay));
            session.refresh_wall_ms = Some(wall_due);
        });
        if let Some(stored) = rotated {
            out.push(Effect::Save(Some(stored)));
        }
        self.ask_profile(out);
    }

    pub(crate) fn with_session(&mut self, change: impl FnOnce(&mut Session)) {
        if let State::In(session) = &mut self.state {
            change(session);
        }
    }
}
