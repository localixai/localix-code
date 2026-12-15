//! A sign-in attempt and the calls that start, join, replace and end one. An attempt is in
//! memory alone (a restart forgets it) and ends exactly once, by [`Account::end`]: every begin
//! still waiting is answered, a browser still waiting is shown why, the loopback port closes,
//! and clients see `ended`.

use std::time::Duration;

use localixd_contracts::ext::account::{
    ATTEMPT_MS, AttemptId, AuthAttempt, AuthBeginResult, AuthEnded, AuthEndedWhy, AuthHow,
    LocalixAccount,
};
use localixd_contracts::time::{Now, Timestamp};
use localixd_contracts::wire::Open;

use crate::io::{Answer, CallId, Effect, HttpId, Page, PageId, Refusal, Seed};
use crate::machine::{Account, State};
use crate::oidc::{Discovery, Tokens};
use crate::secrets::{Secret, Secrets};

/// Where an attempt is.
#[derive(Debug)]
pub(crate) enum Stage {
    /// Reading the issuer's discovery document.
    Discovering(HttpId),
    /// Browser: the loopback port is being opened.
    Listening,
    /// Browser: waiting for the person's browser at `redirect`.
    Waiting { redirect: String },
    /// Code: asking for a device code.
    Authorizing(HttpId),
    /// Code: asking whether the person has typed the code yet.
    Polling {
        device_code: Secret,
        interval_ms: u64,
        ask: Ask,
    },
    /// Browser: the code it brought being exchanged.
    Exchanging(HttpId),
    /// Reading the issuer's keys to check the ID token.
    Verifying { id: HttpId, tokens: Tokens },
    /// The ID token held: reading the account's profile at the UserInfo endpoint before the
    /// sign-in is kept (`profile.rs`).
    Profiling {
        id: HttpId,
        tokens: Tokens,
        account: LocalixAccount,
        refresh: Secret,
    },
}

/// The next ask of a device code: in flight since `at`, or held until `At` (the issuer's
/// interval, RFC 8628 section 3.5, when it answered sooner than the interval).
#[derive(Debug, Clone, Copy)]
pub(crate) enum Ask {
    Sent { id: HttpId, at: Now },
    At(Now),
}

/// One attempt.
#[derive(Debug)]
pub(crate) struct Attempt {
    pub(crate) secrets: Secrets,
    pub(crate) how: AuthHow,
    pub(crate) expires: Now,
    /// Begins answered once the address is known.
    pub(crate) waiters: Vec<CallId>,
    /// The address, and the code to type there.
    pub(crate) shown: Option<(String, Option<String>)>,
    /// Browser: whether a loopback port was asked for (closed when the attempt ends).
    pub(crate) listens: bool,
    /// Browser: its request that brought the code, answered with the outcome.
    pub(crate) page: Option<PageId>,
    pub(crate) stage: Stage,
}

impl Attempt {
    pub(crate) fn waits(&self, id: HttpId) -> bool {
        match &self.stage {
            Stage::Discovering(waits)
            | Stage::Authorizing(waits)
            | Stage::Exchanging(waits)
            | Stage::Verifying { id: waits, .. }
            | Stage::Profiling { id: waits, .. }
            | Stage::Polling {
                ask: Ask::Sent { id: waits, .. },
                ..
            } => *waits == id,
            Stage::Polling {
                ask: Ask::At(_), ..
            }
            | Stage::Listening
            | Stage::Waiting { .. } => false,
        }
    }

    pub(crate) fn next_due(&self) -> Now {
        match self.stage {
            Stage::Polling {
                ask: Ask::At(at), ..
            } => at.min(self.expires),
            Stage::Discovering(_)
            | Stage::Listening
            | Stage::Waiting { .. }
            | Stage::Authorizing(_)
            | Stage::Polling { .. }
            | Stage::Exchanging(_)
            | Stage::Verifying { .. }
            | Stage::Profiling { .. } => self.expires,
        }
    }

    /// The loopback port of a browser attempt closed, once it was asked to open.
    pub(crate) fn close(&self, out: &mut Vec<Effect>) {
        if self.listens {
            out.push(Effect::Unlisten(self.secrets.attempt.clone()));
        }
    }

    /// The attempt as clients see it, once its address is known.
    pub(crate) fn shown(&self, expires_at: Option<Timestamp>) -> Option<AuthAttempt> {
        let (url, user_code) = self.shown.clone()?;
        Some(AuthAttempt {
            attempt_id: self.secrets.attempt.clone(),
            how: Open::Known(self.how),
            url,
            user_code,
            expires_at: expires_at?,
        })
    }
}

impl Account {
    pub(crate) fn begin(
        &mut self,
        now: Now,
        call: CallId,
        how: AuthHow,
        seed: &Seed,
        out: &mut Vec<Effect>,
    ) {
        if matches!(self.state, State::In(_)) {
            out.push(Effect::Answer(call, Answer::Refused(Refusal::SignedIn)));
            return;
        }
        match self.take() {
            Some(mut same) if same.how == how => {
                same.waiters.push(call);
                self.put(same);
                self.answer_waiters(out);
                return;
            }
            Some(other) => self.end(other, AuthEndedWhy::Replaced, None, out),
            None => {}
        }
        let mut fresh = Attempt {
            secrets: Secrets::from_seed(seed),
            how,
            expires: now.after(Duration::from_millis(ATTEMPT_MS)),
            waiters: vec![call],
            shown: None,
            listens: false,
            page: None,
            stage: Stage::Listening,
        };
        self.ended = None;
        match self.discovery_or_ask(out) {
            Ok(discovery) => self.proceed(fresh, &discovery, out),
            Err(id) => {
                fresh.stage = Stage::Discovering(id);
                self.put(fresh);
            }
        }
    }

    /// The attempt, past discovery: a port to listen on, or a device code to ask for.
    pub(crate) fn proceed(
        &mut self,
        mut attempt: Attempt,
        discovery: &Discovery,
        out: &mut Vec<Effect>,
    ) {
        match attempt.how {
            AuthHow::Browser => {
                out.push(Effect::Listen(attempt.secrets.attempt.clone()));
                attempt.listens = true;
                attempt.stage = Stage::Listening;
            }
            AuthHow::Code => {
                let Some(device) = &discovery.device else {
                    let words = "the issuer offers no sign-in with a code".to_owned();
                    return self.end(attempt, AuthEndedWhy::Failed, Some(words), out);
                };
                let scope = crate::steps::SCOPE;
                let client_id = localixd_contracts::ext::account::CLIENT_ID;
                let pairs = [("client_id", client_id), ("scope", scope)];
                let id = self.post_proven(device, &pairs, &attempt.secrets.dpop, out);
                attempt.stage = Stage::Authorizing(id);
            }
        }
        self.put(attempt);
    }

    pub(crate) fn cancel(&mut self, call: CallId, which: &AttemptId, out: &mut Vec<Effect>) {
        match self.take_if(which) {
            Some(attempt) => {
                self.end(attempt, AuthEndedWhy::Cancelled, None, out);
                out.push(Effect::Answer(call, Answer::Cancelled));
            }
            None => out.push(Effect::Answer(
                call,
                Answer::Refused(Refusal::UnknownAttempt),
            )),
        }
    }

    /// The attempt `which`, taken out of the state, when it is the one waiting.
    pub(crate) fn take_if(&mut self, which: &AttemptId) -> Option<Attempt> {
        match &mut self.state {
            State::Out { attempt, .. }
                if attempt
                    .as_ref()
                    .is_some_and(|a| &a.secrets.attempt == which) =>
            {
                attempt.take()
            }
            State::Out { .. } | State::In(_) => None,
        }
    }

    /// The attempt waiting, taken out of the state.
    pub(crate) const fn take(&mut self) -> Option<Attempt> {
        match &mut self.state {
            State::Out { attempt, .. } => attempt.take(),
            State::In(_) => None,
        }
    }

    /// `attempt` put back as the one waiting.
    pub(crate) fn put(&mut self, fresh: Attempt) {
        if let State::Out { attempt, .. } = &mut self.state {
            *attempt = Some(fresh);
        }
    }

    /// Every begin waiting answered, once the address is known.
    pub(crate) fn answer_waiters(&mut self, out: &mut Vec<Effect>) {
        let expires_at = self
            .attempt()
            .and_then(|attempt| self.wall(attempt.expires));
        let State::Out {
            attempt: Some(attempt),
            ..
        } = &mut self.state
        else {
            return;
        };
        let (Some((url, user_code)), Some(expires_at)) = (&attempt.shown, expires_at) else {
            return;
        };
        for call in attempt.waiters.drain(..) {
            let begun = AuthBeginResult {
                attempt_id: attempt.secrets.attempt.clone(),
                url: url.clone(),
                user_code: user_code.clone(),
                expires_at: expires_at.clone(),
                meta: None,
            };
            out.push(Effect::Answer(call, Answer::Begun(begun)));
        }
    }

    /// `attempt` (already taken out) ended without a sign-in.
    pub(crate) fn end(
        &mut self,
        attempt: Attempt,
        why: AuthEndedWhy,
        words: Option<String>,
        out: &mut Vec<Effect>,
    ) {
        let said = words.clone().unwrap_or_else(|| ended_words(why).to_owned());
        for call in &attempt.waiters {
            out.push(Effect::Answer(
                *call,
                Answer::Refused(Refusal::Failed(said.clone())),
            ));
        }
        if let Some(page) = attempt.page {
            let shown = if why == AuthEndedWhy::Denied {
                DECLINED
            } else {
                FAILED
            };
            out.push(Effect::Page(page, shown));
        }
        attempt.close(out);
        let attempt_id = attempt.secrets.attempt;
        self.ended = Some(AuthEnded {
            attempt_id,
            why: Open::Known(why),
            message: words,
        });
    }
}

const fn ended_words(why: AuthEndedWhy) -> &'static str {
    match why {
        AuthEndedWhy::Cancelled => "the sign-in was cancelled",
        AuthEndedWhy::Replaced => "a sign-in of the other kind began",
        AuthEndedWhy::Expired => "the sign-in waited too long",
        AuthEndedWhy::Denied => "the sign-in was declined",
        AuthEndedWhy::Failed => "the sign-in failed",
    }
}

/// The browser's page when the sign-in is done.
pub(crate) const SIGNED_IN: Page = Page {
    status: 200,
    heading: "Signed in to Localix",
    text: "You can close this tab and go back to Localix.",
};
const DECLINED: Page = Page {
    status: 200,
    heading: "Sign-in declined",
    text: "Nothing was changed. You can close this tab.",
};
const FAILED: Page = Page {
    status: 200,
    heading: "Sign-in did not finish",
    text: "Go back to Localix to try again.",
};
