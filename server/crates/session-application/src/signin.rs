//! Signing in (docs/SESSION.md, "Signing in"): `start` keeps a flow under a new cookie and gives
//! the issuer's address; `callback` takes the flow out whatever comes of it, then exchanges the
//! code, judges the ID token, asks UserInfo once and makes a session, or tells the page why not.

use crate::service::SessionService;
use crate::tokens::Audience;
use crate::upstream::{AuthorizeAsk, Tokens};
use session_domain::{
    Account, Flow, Outcome, Profile, ReturnPath, Seconds, Session, Sid, SignInAsk,
};

/// A sign-in started: the flow's cookie and the issuer's address.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Started {
    /// The flow cookie's value.
    pub cookie: String,
    /// Where the browser goes.
    pub location: String,
}

/// The callback's query.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct CallbackAsk {
    /// `state`.
    pub state: Option<String>,
    /// `code`.
    pub code: Option<String>,
    /// `error`.
    pub error: Option<String>,
    /// `iss`: the issuer that answered (RFC 9207), when it says.
    pub iss: Option<String>,
}

/// Where a callback lands the browser, and the session it made.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Landing {
    /// The path of this origin the browser goes to.
    pub location: String,
    /// The new session's cookie value and its seconds, when one was made.
    pub session: Option<(String, Seconds)>,
}

impl Landing {
    fn told(back: &ReturnPath, outcome: &Outcome) -> Self {
        Self {
            location: back.with_outcome(outcome),
            session: None,
        }
    }
}

impl SessionService {
    /// Starts a sign-in for `ask`; none while the issuer's discovery has not been read.
    ///
    /// # Errors
    /// `StoreDown` when the flow could not be kept.
    pub async fn start(&self, ask: SignInAsk) -> Result<Option<Started>, crate::StoreDown> {
        let random = &self.ports.random;
        let (cookie, state, nonce) = (random.token(32), random.token(16), random.token(16));
        let verifier = random.token(32);
        let challenge = self.ports.digests.s256(&verifier);
        let wanted = AuthorizeAsk {
            state: state.clone(),
            nonce: nonce.clone(),
            challenge,
            provider: ask.provider,
            quiet: ask.quiet,
        };
        let Some(location) = self.ports.issuer.authorize(wanted).await else {
            return Ok(None);
        };
        let now = self.now();
        let flow = Flow {
            state,
            nonce,
            verifier,
            back: ask.back,
            quiet: ask.quiet,
            began: now,
        };
        let cutoff = Self::before(now, self.settings.flow);
        let digest = self.ports.digests.digest(&cookie);
        self.ports.store.put_flow(digest, flow, cutoff).await?;
        Ok(Some(Started { cookie, location }))
    }

    /// Ends the flow of the cookie `flow` with the issuer's answer `ask`; `old` is the session
    /// cookie the browser still holds, ended as by sign-out when a new session is made.
    ///
    /// # Errors
    /// `StoreDown` when the store could not answer.
    pub async fn callback(
        &self,
        flow: Option<&str>,
        ask: CallbackAsk,
        old: Option<&str>,
    ) -> Result<Landing, crate::StoreDown> {
        let root = ReturnPath::parse(None);
        let Some(secret) = flow else {
            return Ok(Landing::told(&root, &Outcome::Forged));
        };
        let taken = self
            .ports
            .store
            .take_flow(self.ports.digests.digest(secret))
            .await?;
        let now = self.now();
        let flow = taken.filter(|f| f.is_live(now, self.settings.flow));
        let Some(flow) = flow.filter(|f| ask.state.as_deref().is_some_and(|s| f.is_state(s)))
        else {
            return Ok(Landing::told(&root, &Outcome::Forged));
        };
        // An answer that names another issuer is not this sign-in's (RFC 9207, RFC 9700 4.4).
        if ask
            .iss
            .as_deref()
            .is_some_and(|iss| iss != self.settings.issuer)
        {
            return Ok(Landing::told(&flow.back, &Outcome::Forged));
        }
        if let Some(error) = ask.error {
            return Ok(Landing::told(&flow.back, &Outcome::issuer(&error)));
        }
        let Some((account, sid, tokens, profile)) =
            self.signed_in(&flow, ask.code.as_deref()).await
        else {
            return Ok(Landing::told(&flow.back, &Outcome::Failed));
        };
        let Some(refresh) = tokens.refresh.clone() else {
            return Ok(Landing::told(&flow.back, &Outcome::Failed));
        };
        if old.is_some() {
            self.sign_out(old).await?;
        }
        let made = self.make(account, sid, &refresh, profile, &tokens).await?;
        Ok(Landing {
            location: flow.back.as_str().to_owned(),
            session: Some(made),
        })
    }

    /// The account, its issuer's session, the tokens and the profile of the code, when every
    /// check holds: the exchange, the ID token, and UserInfo naming the same `sub`.
    async fn signed_in(
        &self,
        flow: &Flow,
        code: Option<&str>,
    ) -> Option<(Account, Sid, Tokens, Profile)> {
        let issuer = &self.ports.issuer;
        let tokens = issuer.exchange(code?, &flow.verifier).await.ok()?;
        let claims = issuer.id_claims(tokens.id_token.as_deref()?).await?;
        let s = &self.settings;
        let (account, sid) = claims
            .check(&s.issuer, &s.client, &flow.nonce, self.now())
            .ok()?;
        let info = issuer.userinfo(&tokens.access).await?;
        (info.sub == account.sub.as_str()).then_some((account, sid, tokens, info.profile))
    }

    /// Keeps a new session and holds its first access token (the issuer's own).
    async fn make(
        &self,
        account: Account,
        sid: Sid,
        refresh: &str,
        profile: Profile,
        tokens: &Tokens,
    ) -> Result<(String, Seconds), crate::StoreDown> {
        let now = self.now();
        let id = self.ports.random.session_id();
        let cookie = self.ports.random.token(32);
        let sealed = self.ports.sealer.seal(&id, refresh);
        let session = Session {
            id: id.clone(),
            account,
            sid,
            sealed,
            profile,
            began: now,
            used: now,
            profiled: now,
        };
        let life = self.settings.life;
        let cutoffs = (Self::before(now, life.idle), Self::before(now, life.max));
        let left = session.left(now, life);
        let digest = self.ports.digests.digest(&cookie);
        self.ports
            .store
            .put_session(digest, session, cutoffs)
            .await?;
        let exp = self.exp_of(tokens.exp, tokens.expires_in);
        self.hold(&id, Audience::Issuer, tokens.access.clone(), exp);
        Ok((cookie, left))
    }

    /// The moment `span` before `now`.
    pub(crate) fn before(
        now: session_domain::Timestamp,
        span: Seconds,
    ) -> session_domain::Timestamp {
        session_domain::Timestamp::from_secs(now.secs().saturating_sub(span.secs()))
    }
}

#[cfg(test)]
#[path = "signin_tests.rs"]
mod tests;
