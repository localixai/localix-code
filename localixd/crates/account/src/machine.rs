//! The sign-in machine: where the sign-in stands ([`State`], closed, P3), the issuer's
//! discovery document once read, and the one snapshot clients were last told. Each input is
//! handled by the module of its flow (`attempt.rs` and `steps.rs` for a sign-in, `session.rs`
//! for a kept sign-in and a sign-out); afterwards, if the snapshot changed, every client is told
//! once ([`Effect::Changed`]).

use localixd_contracts::ext::account::{AuthSnapshot, AuthState, LocalixAccount, NeedsLoginReason};
use localixd_contracts::time::{Now, Timestamp};
use localixd_contracts::wire::Open;

use crate::attempt::Attempt;
use crate::form;
use crate::io::{Answer, Effect, HttpId, Input, Request, Response, Settings};
use crate::oidc::{self, Discovery};
use crate::secrets::Secret;
use crate::session::Session;
use crate::sign_out::Revoke;
use crate::stored::Stored;

/// Where the sign-in stands. An attempt exists only while not signed in: a person signed in
/// signs out before signing in again.
#[derive(Debug)]
#[expect(
    clippy::large_enum_variant,
    reason = "one state for the one machine: boxing an attempt saves nothing"
)]
pub(crate) enum State {
    /// Not signed in: perhaps an account that needs a login, perhaps an attempt waiting.
    Out {
        needs: Option<(LocalixAccount, NeedsLoginReason)>,
        attempt: Option<Attempt>,
    },
    /// Signed in.
    In(Session),
}

/// The daemon's sign-in with the person's Localix Account.
#[derive(Debug)]
pub struct Account {
    pub(crate) settings: Settings,
    pub(crate) state: State,
    pub(crate) discovery: Option<Discovery>,
    pub(crate) revokes: Vec<Revoke>,
    pub(crate) ended: Option<localixd_contracts::ext::account::AuthEnded>,
    pub(crate) problem: Option<String>,
    next_http: u64,
    told: AuthSnapshot,
    /// The relay's token the shell was last given.
    relay_told: Option<Secret>,
}

impl Account {
    /// The machine, from what `account.json` held (`Ok(None)` for no file), at `now`. A kept
    /// sign-in is refreshed at once (`next_due` is `now`): the access token lives in memory.
    #[must_use]
    pub fn new(settings: Settings, loaded: Result<Option<Stored>, String>, now: Now) -> Self {
        let mut problem = None;
        let state = match loaded {
            Err(error) => {
                problem = Some(format!("account.json could not be read: {error}"));
                State::Out {
                    needs: None,
                    attempt: None,
                }
            }
            Ok(None) => State::Out {
                needs: None,
                attempt: None,
            },
            Ok(Some(stored)) => Self::kept(&settings, &stored, now),
        };
        let mut account = Self {
            settings,
            state,
            discovery: None,
            revokes: Vec::new(),
            ended: None,
            problem,
            next_http: 0,
            told: AuthSnapshot::signed_out(),
            relay_told: None,
        };
        account.told = account.snapshot();
        account
    }

    fn kept(settings: &Settings, stored: &Stored, now: Now) -> State {
        let needs = |reason| State::Out {
            needs: Some((stored.account(), reason)),
            attempt: None,
        };
        if stored.issuer != settings.issuer.as_str() {
            return needs(NeedsLoginReason::IssuerChanged);
        }
        match &stored.refresh_token {
            Some(token) => {
                let relay = settings.relay.as_deref();
                State::In(Session::kept(stored.account(), token, relay, now))
            }
            None => needs(NeedsLoginReason::RefreshRefused),
        }
    }

    /// `input` handled at `now`; what the shell must do is pushed to `out`.
    pub fn on(&mut self, now: Now, input: Input, out: &mut Vec<Effect>) {
        match input {
            Input::Status(call) => out.push(Effect::Answer(
                call,
                Answer::Status(Box::new(self.snapshot())),
            )),
            Input::Begin { call, how, seed } => self.begin(now, call, how, &seed, out),
            Input::Cancel { call, attempt } => self.cancel(call, &attempt, out),
            Input::SignOut(call) => self.sign_out(call, out),
            Input::Listening { attempt, port } => self.listening(&attempt, port, out),
            Input::Callback {
                attempt,
                page,
                params,
            } => {
                self.callback(&attempt, page, &params, out);
            }
            Input::Http { id, answer } => self.answered(now, id, answer, out),
            Input::Saved(Ok(())) => self.problem = None,
            Input::Saved(Err(error)) => {
                self.problem = Some(format!("account.json could not be written: {error}"));
            }
            Input::Due => self.due(now, out),
        }
        let snapshot = self.snapshot();
        if snapshot != self.told {
            self.told = snapshot.clone();
            out.push(Effect::Changed(Box::new(snapshot)));
        }
        let relay = self.relay_token().cloned();
        if relay != self.relay_told {
            self.relay_told.clone_from(&relay);
            out.push(Effect::Relay(relay));
        }
    }

    fn answered(
        &mut self,
        now: Now,
        id: HttpId,
        answer: Result<Response, String>,
        out: &mut Vec<Effect>,
    ) {
        if self.attempt().is_some_and(|attempt| attempt.waits(id)) {
            self.attempt_answered(now, answer, out);
        } else if matches!(&self.state, State::In(session) if session.waits(id)) {
            self.session_answered(now, answer, out);
        } else if matches!(&self.state, State::In(session) if session.relay_waits(id)) {
            self.relay_answered(now, answer, out);
        } else if matches!(&self.state, State::In(session) if session.profiling == Some(id)) {
            self.profile_answered(answer, out);
        } else if matches!(&self.state, State::In(session) if session.picturing == Some(id)) {
            self.picture_answered(answer, out);
        } else if let Some(at) = self.revokes.iter().position(|revoke| revoke.waits(id)) {
            self.revoke_answered(at, answer, out);
        }
    }

    fn due(&mut self, now: Now, out: &mut Vec<Effect>) {
        self.attempt_due(now, out);
        self.session_due(now, out);
    }

    /// The next moment the machine must be woken with [`Input::Due`]: an attempt's end, a
    /// device code's next ask the issuer's interval holds back, a refresh 60 s before the access
    /// token or the relay's ends (or a retry after the issuer failed).
    #[must_use]
    pub fn next_due(&self) -> Option<Now> {
        match &self.state {
            State::Out { attempt, .. } => attempt.as_ref().map(Attempt::next_due),
            State::In(session) => session.next_due(),
        }
    }

    /// The access token while signed in and once one is held: what a later request to a Localix
    /// service carries. Never logged (S7).
    #[must_use]
    pub fn access_token(&self) -> Option<&Secret> {
        match &self.state {
            State::In(session) => session.access(),
            State::Out { .. } => None,
        }
    }

    /// Where the sign-in stands, whole, as clients are told.
    #[must_use]
    pub fn snapshot(&self) -> AuthSnapshot {
        let (state, account, attempt, reason) = match &self.state {
            State::In(session) => (
                AuthState::SignedIn,
                Some(session.account.clone()),
                None,
                None,
            ),
            State::Out { needs, attempt } => {
                let state = match (attempt, needs) {
                    (Some(_), _) => AuthState::SigningIn,
                    (None, Some(_)) => AuthState::NeedsLogin,
                    (None, None) => AuthState::SignedOut,
                };
                let shown = attempt
                    .as_ref()
                    .and_then(|attempt| attempt.shown(self.wall(attempt.expires)));
                let (account, reason) = needs
                    .clone()
                    .map_or((None, None), |(a, r)| (Some(a), Some(r)));
                (state, account, shown, reason)
            }
        };
        AuthSnapshot {
            state: Open::Known(state),
            account,
            attempt,
            reason: reason.map(Open::Known),
            ended: self.ended.clone(),
            problem: self.problem.clone().or_else(|| match &self.state {
                State::In(session) => session.unread.clone(),
                State::Out { .. } => None,
            }),
        }
    }

    /// The wall-clock moment of `now`; `None` past the year 9999.
    pub(crate) fn wall(&self, now: Now) -> Option<Timestamp> {
        Timestamp::from_unix_millis(self.unix_ms(now))
    }

    /// Milliseconds since the Unix epoch at `now`.
    pub(crate) const fn unix_ms(&self, now: Now) -> u64 {
        self.settings.wall_ms.saturating_add(now.as_millis())
    }

    pub(crate) const fn attempt(&self) -> Option<&Attempt> {
        match &self.state {
            State::Out { attempt, .. } => attempt.as_ref(),
            State::In(_) => None,
        }
    }

    /// A `GET` of `url`.
    pub(crate) fn get(&mut self, url: &str, out: &mut Vec<Effect>) -> HttpId {
        self.send(
            Request {
                url: url.to_owned(),
                form: None,
                bearer: None,
            },
            out,
        )
    }

    /// A `GET` of `url` carrying `token` (the UserInfo endpoint's).
    pub(crate) fn get_bearer(&mut self, url: &str, token: Secret, out: &mut Vec<Effect>) -> HttpId {
        self.send(
            Request {
                url: url.to_owned(),
                form: None,
                bearer: Some(token),
            },
            out,
        )
    }

    /// `pairs` posted to `url` as a form.
    pub(crate) fn post(
        &mut self,
        url: &str,
        pairs: &[(&str, &str)],
        out: &mut Vec<Effect>,
    ) -> HttpId {
        let form = Some(form::encode(pairs));
        self.send(
            Request {
                url: url.to_owned(),
                form,
                bearer: None,
            },
            out,
        )
    }

    fn send(&mut self, request: Request, out: &mut Vec<Effect>) -> HttpId {
        self.next_http += 1;
        let id = HttpId(self.next_http);
        out.push(Effect::Http(id, request));
        id
    }

    /// The discovery document when it was read, or a request for it.
    pub(crate) fn discovery_or_ask(&mut self, out: &mut Vec<Effect>) -> Result<Discovery, HttpId> {
        if let Some(discovery) = &self.discovery {
            return Ok(discovery.clone());
        }
        let url = self.settings.issuer.discovery();
        Err(self.get(&url, out))
    }

    /// The discovery document in `answer`, kept for every later flow.
    pub(crate) fn discovered(
        &mut self,
        answer: Result<Response, String>,
    ) -> Result<Discovery, String> {
        let response =
            answer.map_err(|error| format!("the issuer could not be reached: {error}"))?;
        if response.status != 200 {
            return Err(format!(
                "the issuer answered {} for its discovery document",
                response.status
            ));
        }
        let discovery = oidc::discovery(&response.body, &self.settings.issuer)?;
        self.discovery = Some(discovery.clone());
        Ok(discovery)
    }
}
