//! A kept sign-in and its end. The access token lives in memory and is refreshed 60 s before it
//! ends (RFC 6749 section 6); when the issuer refuses the refresh token (`invalid_grant`) the
//! account needs a login, kept apart from a sign-out, which is the person's own. A sign-out
//! forgets the sign-in here first, then asks the issuer to revoke the refresh token (RFC 7009),
//! and says whether it did: a sign-out never waits on the network (`sign_out.rs`). Each time the
//! account's own token is renewed its profile is read again (`profile.rs`). The relay's token
//! (`relay.rs`), a second access token of the same refresh token, is renewed the same way.

use localixd_contracts::ext::account::{CLIENT_ID, LocalixAccount, NeedsLoginReason};
use localixd_contracts::time::Now;

use crate::dpop::DpopKey;
use crate::io::{Effect, HttpId, Response};
use crate::machine::{Account, State};
use crate::oidc::{self, TokenAnswer, Tokens};
use crate::relay::Relay;
use crate::renewal::{Refresh, Renewal, Token};
use crate::secrets::Secret;
use crate::stored::Stored;

/// What a session reports when the issuer rejects its DPoP proof (e.g. a clock skew past 60 s).
const DPOP_REFUSED: &str = "the issuer refused the proof of this computer's key";

/// A sign-in kept.
#[derive(Debug)]
pub(crate) struct Session {
    pub(crate) account: LocalixAccount,
    pub(crate) refresh: Secret,
    /// The DPoP key the grant is bound to: every refresh and UserInfo request proves it.
    pub(crate) key: DpopKey,
    /// The account's own access token, which the profile is asked with.
    own: Renewal,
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
            own: Renewal::due(now),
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
        let mut session = Self::kept(account, (refresh, key), relay, now);
        session.own.renewed(tokens, now, wall_ms);
        session.unread = unread;
        session
    }

    /// The sign-in as `account.json` keeps it.
    pub(crate) fn stored(&self) -> Stored {
        Stored::new(&self.account, Some((&self.refresh, &self.key)))
    }

    /// The renewal of `token`; none for the relay's where no relay is set.
    fn renewal(&mut self, token: Token) -> Option<&mut Renewal> {
        match token {
            Token::Own => Some(&mut self.own),
            Token::Relay => self.relay.as_mut().map(|relay| &mut relay.renewal),
        }
    }

    /// Pulls each scheduled refresh the wall clock has jumped past forward to `now`.
    pub(crate) fn sync_wall(&mut self, now: Now, wall_ms: u64) {
        self.own.sync_wall(now, wall_ms);
        if let Some(relay) = &mut self.relay {
            relay.renewal.sync_wall(now, wall_ms);
        }
    }

    /// Which token's refresh the request `id` is of, if it is one's.
    pub(crate) fn refreshing(&self, id: HttpId) -> Option<Token> {
        let relay = self.relay.as_ref();
        if self.own.waits(id) {
            Some(Token::Own)
        } else if relay.is_some_and(|relay| relay.renewal.waits(id)) {
            Some(Token::Relay)
        } else {
            None
        }
    }

    /// Whether no refresh is in flight: the one refresh token is spent by one request at a time.
    const fn quiet(&self) -> bool {
        let relay = match &self.relay {
            Some(relay) => relay.renewal.step,
            None => self.own.step,
        };
        matches!((self.own.step, relay), (Refresh::At(_), Refresh::At(_)))
    }

    /// Which token is to be renewed at `now`, the account's own first; none while a refresh is
    /// in flight.
    fn due(&self, now: Now) -> Option<Token> {
        let due = |renewal: &Renewal| matches!(renewal.step, Refresh::At(at) if at <= now);
        if !self.quiet() {
            None
        } else if due(&self.own) {
            Some(Token::Own)
        } else {
            let relay = self.relay.as_ref()?;
            due(&relay.renewal).then_some(Token::Relay)
        }
    }

    /// The earlier of the two refreshes' due moments, none while one is in flight.
    pub(crate) fn next_due(&self) -> Option<Now> {
        let Refresh::At(own) = self.own.step else {
            return None;
        };
        match self.relay.as_ref().map(|relay| relay.renewal.step) {
            None => Some(own),
            Some(Refresh::At(relay)) => Some(own.min(relay)),
            Some(Refresh::Discovering(_) | Refresh::Asking(_)) => None,
        }
    }

    /// The access token, once one is held.
    pub(crate) const fn access(&self) -> Option<&Secret> {
        self.own.token.as_ref()
    }
}

impl Account {
    /// The refresh that is due asked, when nothing else is in flight.
    pub(crate) fn refresh_due(&mut self, now: Now, out: &mut Vec<Effect>) {
        let State::In(session) = &self.state else {
            return;
        };
        let Some(token) = session.due(now) else {
            return;
        };
        let step = match self.discovery_or_ask(out) {
            Ok(discovery) => Refresh::Asking(self.ask_refresh(token, &discovery.token, out)),
            Err(id) => Refresh::Discovering(id),
        };
        self.with_renewal(token, |renewal| renewal.step = step);
    }

    fn ask_refresh(&mut self, token: Token, token_endpoint: &str, out: &mut Vec<Effect>) -> HttpId {
        let State::In(session) = &self.state else {
            return HttpId(0);
        };
        let (refresh, key) = (session.refresh.expose().to_owned(), session.key.clone());
        let mut pairs = vec![
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh.as_str()),
            ("client_id", CLIENT_ID),
        ];
        let relay = (session.relay.as_ref()).map(|relay| relay.origin.clone());
        if token == Token::Relay {
            let Some(origin) = &relay else {
                return HttpId(0);
            };
            pairs.push(("resource", origin.as_str()));
        }
        self.post_proven(token_endpoint, &pairs, &key, out)
    }

    /// The issuer's answer to the refresh of `token`.
    pub(crate) fn refresh_answered(
        &mut self,
        token: Token,
        now: Now,
        answer: Result<Response, String>,
        out: &mut Vec<Effect>,
    ) {
        let State::In(session) = &mut self.state else {
            return;
        };
        let Some(step) = session.renewal(token).map(|renewal| renewal.step) else {
            return;
        };
        let outcome = match step {
            Refresh::Discovering(_) => match self.discovered(answer) {
                Ok(discovery) => {
                    let id = self.ask_refresh(token, &discovery.token, out);
                    let asking = Refresh::Asking(id);
                    return self.with_renewal(token, |renewal| renewal.step = asking);
                }
                Err(words) => TokenAnswer::Broken(words),
            },
            Refresh::Asking(_) => answer
                .as_ref()
                .map_or_else(|e| TokenAnswer::Broken(e.clone()), oidc::token_answer),
            Refresh::At(_) => return,
        };
        match outcome {
            TokenAnswer::Tokens(tokens) => self.refreshed(token, now, &tokens, out),
            TokenAnswer::Refused { error, .. } if error == "invalid_grant" => {
                self.refresh_refused(out);
            }
            TokenAnswer::Refused { error, .. } | TokenAnswer::Broken(error) => {
                // A refused proof of the key is said, not only retried: the person sees why
                // the sign-in stopped renewing.
                if error == "invalid_dpop_proof" {
                    self.with_session(|session| session.unread = Some(DPOP_REFUSED.to_owned()));
                }
                self.with_renewal(token, |renewal| renewal.failed(now));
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

    fn refreshed(&mut self, token: Token, now: Now, tokens: &Tokens, out: &mut Vec<Effect>) {
        let wall_ms = self.unix_ms(now);
        self.with_session(|session| {
            if let Some(refresh) = tokens.refresh.clone().filter(|new| *new != session.refresh) {
                session.refresh = refresh;
                out.push(Effect::Save(Some(session.stored())));
            }
            if session.unread.as_deref() == Some(DPOP_REFUSED) {
                session.unread = None;
            }
        });
        self.with_renewal(token, |renewal| renewal.renewed(tokens, now, wall_ms));
        if token == Token::Own {
            self.ask_profile(out);
        }
    }

    pub(crate) fn with_renewal(&mut self, token: Token, change: impl FnOnce(&mut Renewal)) {
        self.with_session(|session| {
            if let Some(renewal) = session.renewal(token) {
                change(renewal);
            }
        });
    }

    pub(crate) fn with_session(&mut self, change: impl FnOnce(&mut Session)) {
        if let State::In(session) = &mut self.state {
            change(session);
        }
    }
}
