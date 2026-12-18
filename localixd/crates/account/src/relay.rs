//! The relay's access token (`docs/link.md`, "Admission"): a second access token of the same
//! sign-in, asked by a refresh that names the relay as its `resource` (RFC 8707), so its `aud` is
//! the relay and no other service would take it. It lives in memory beside the account's own and
//! is renewed 60 s before it ends, by its own due moment (E5).
//!
//! The two refreshes spend one refresh token, which the issuer may rotate: one is in flight at a
//! time, so neither ever sends a token the other's answer replaced. A refresh the issuer refuses
//! (`invalid_grant`) is the sign-in's end, as the account's own is; any other failure is retried
//! after 5 s, doubling to 300 s. A token the relay refused is renewed at once (`relay_refused`),
//! so a link never dials again with one the relay will not take. A sign-out or a needed login
//! drops it with the session.

use localixd_contracts::ext::account::CLIENT_ID;
use localixd_contracts::time::Now;

use crate::io::{Effect, HttpId, Response};
use crate::machine::{Account, State};
use crate::oidc::{self, TokenAnswer, Tokens};
use crate::secrets::Secret;
use crate::session::{DPOP_REFUSED, Refresh, refresh_delay, retry_after};
use crate::stored::Stored;

/// The relay's token of a kept sign-in.
#[derive(Debug)]
pub(crate) struct Relay {
    /// The relay's address, the token's `resource`.
    origin: String,
    /// The token, once one is held.
    pub(crate) token: Option<Secret>,
    pub(crate) step: Refresh,
    /// Wall-clock deadline (Unix ms) for renewing the relay token across system sleep.
    refresh_wall_ms: Option<u64>,
    failures: u32,
}

impl Relay {
    /// A relay token for `origin`, asked first at `now`.
    pub(crate) const fn new(origin: String, now: Now) -> Self {
        Self {
            origin,
            token: None,
            step: Refresh::At(now),
            refresh_wall_ms: None,
            failures: 0,
        }
    }

    pub(crate) fn sync_wall(&mut self, now: Now, wall_ms: u64) {
        if self.refresh_wall_ms.is_some_and(|due| wall_ms >= due)
            && matches!(self.step, Refresh::At(_))
        {
            self.step = Refresh::At(now);
            self.refresh_wall_ms = None;
        }
    }

    pub(crate) fn waits(&self, id: HttpId) -> bool {
        matches!(self.step, Refresh::Discovering(waits) | Refresh::Asking(waits) if waits == id)
    }
}

impl Account {
    /// The relay's refresh, when it is due and nothing else is in flight.
    pub(crate) fn relay_due(&mut self, now: Now, out: &mut Vec<Effect>) {
        let State::In(session) = &self.state else {
            return;
        };
        let due = session.quiet()
            && (session.relay.as_ref())
                .is_some_and(|relay| matches!(relay.step, Refresh::At(at) if at <= now));
        if !due {
            return;
        }
        let step = match self.discovery_or_ask(out) {
            Ok(discovery) => Refresh::Asking(self.ask_relay(&discovery.token, out)),
            Err(id) => Refresh::Discovering(id),
        };
        self.with_relay(|relay| relay.step = step);
    }

    fn ask_relay(&mut self, token_endpoint: &str, out: &mut Vec<Effect>) -> HttpId {
        let State::In(session) = &self.state else {
            return HttpId(0);
        };
        let Some(relay) = &session.relay else {
            return HttpId(0);
        };
        let (refresh, origin) = (session.refresh.expose().to_owned(), relay.origin.clone());
        let key = session.key.clone();
        let pairs = [
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh.as_str()),
            ("client_id", CLIENT_ID),
            ("resource", origin.as_str()),
        ];
        self.post_proven(token_endpoint, &pairs, &key, out)
    }

    /// The issuer's answer to the relay's refresh.
    pub(crate) fn relay_answered(
        &mut self,
        now: Now,
        answer: Result<Response, String>,
        out: &mut Vec<Effect>,
    ) {
        let State::In(session) = &self.state else {
            return;
        };
        let Some(step) = session.relay.as_ref().map(|relay| relay.step) else {
            return;
        };
        let outcome = match step {
            Refresh::Discovering(_) => match self.discovered(answer) {
                Ok(discovery) => {
                    let id = self.ask_relay(&discovery.token, out);
                    return self.with_relay(|relay| relay.step = Refresh::Asking(id));
                }
                Err(words) => TokenAnswer::Broken(words),
            },
            Refresh::Asking(_) => answer
                .as_ref()
                .map_or_else(|e| TokenAnswer::Broken(e.clone()), oidc::token_answer),
            Refresh::At(_) => return,
        };
        match outcome {
            TokenAnswer::Tokens(tokens) => self.relay_refreshed(now, &tokens, out),
            TokenAnswer::Refused { error, .. } if error == "invalid_grant" => {
                self.refresh_refused(out);
            }
            TokenAnswer::Refused { error, .. } | TokenAnswer::Broken(error) => {
                self.with_session(|session| {
                    if error == "invalid_dpop_proof" {
                        session.unread = Some(DPOP_REFUSED.to_owned());
                    }
                    if let Some(relay) = &mut session.relay {
                        relay.step = Refresh::At(now.after(retry_after(relay.failures)));
                        relay.refresh_wall_ms = None;
                        relay.failures = relay.failures.saturating_add(1);
                    }
                });
            }
        }
    }

    fn relay_refreshed(&mut self, now: Now, tokens: &Tokens, out: &mut Vec<Effect>) {
        let mut rotated = None;
        let delay = refresh_delay(tokens);
        let delay_ms = u64::try_from(delay.as_millis()).unwrap_or(u64::MAX);
        let wall_due = self.unix_ms(now).saturating_add(delay_ms);
        self.with_session(|session| {
            if let Some(refresh) = tokens.refresh.clone().filter(|new| *new != session.refresh) {
                session.refresh = refresh;
                rotated = Some(Stored::new(
                    &session.account,
                    Some((&session.refresh, &session.key)),
                ));
            }
            if session.unread.as_deref() == Some(DPOP_REFUSED) {
                session.unread = None;
            }
        });
        self.with_relay(|relay| {
            relay.token = Some(tokens.access.clone());
            relay.failures = 0;
            relay.step = Refresh::At(now.after(delay));
            relay.refresh_wall_ms = Some(wall_due);
        });
        if let Some(stored) = rotated {
            out.push(Effect::Save(Some(stored)));
        }
    }

    /// The relay refused `token`: when it is the one held and no refresh is in flight, the next
    /// refresh is now, whatever the token's own end said (a machine asleep past it). A word about
    /// a token already replaced changes nothing, so one refusal asks one refresh (E5).
    pub(crate) fn relay_refused(&mut self, now: Now, token: &Secret) {
        self.with_relay(|relay| {
            let held = relay.token.as_ref() == Some(token);
            if held && matches!(relay.step, Refresh::At(_)) {
                relay.step = Refresh::At(now);
                relay.refresh_wall_ms = None;
            }
        });
    }

    fn with_relay(&mut self, change: impl FnOnce(&mut Relay)) {
        self.with_session(|session| {
            if let Some(relay) = &mut session.relay {
                change(relay);
            }
        });
    }

    /// The relay's access token while signed in and once one is held: what the link and the
    /// relay's client carry. Never logged (S7).
    #[must_use]
    pub fn relay_token(&self) -> Option<&Secret> {
        match &self.state {
            State::In(session) => session.relay.as_ref()?.token.as_ref(),
            State::Out { .. } => None,
        }
    }
}
