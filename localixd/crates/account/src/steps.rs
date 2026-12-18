//! An attempt's steps after it began (the browser's own are `browser.rs`'s): the discovery
//! document read, the browser's code exchanged, a device code asked for and asked about (RFC
//! 8628 sections 3.4 and 3.5: on `authorization_pending` asked again at once, the issuer holding
//! each ask until it has news, and never sooner than its interval after the last ask, so an
//! issuer that does not hold is not asked in a loop; `slow_down` adds five seconds to the
//! interval), and the ID token checked against the issuer's keys; then the profile is read at
//! the UserInfo endpoint (`profile.rs`) and the account kept.

use std::time::Duration;

use localixd_contracts::ext::account::{AuthEndedWhy, AuthHow, CLIENT_ID, LocalixAccount};
use localixd_contracts::time::Now;

use crate::attempt::{Ask, Attempt, SIGNED_IN, Stage};
use crate::io::{Effect, Response};
use crate::jwt::{self, Expect};
use crate::machine::{Account, State};
use crate::oidc::{self, TokenAnswer, Tokens};
use crate::secrets::Secret;
use crate::session::Session;
use crate::stored::Stored;

/// What the daemon asks to be given: who the person is, and a refresh token to keep it so.
pub(crate) const SCOPE: &str = "openid email profile offline_access";

const DEVICE_GRANT: &str = "urn:ietf:params:oauth:grant-type:device_code";

impl Account {
    /// The issuer answered the attempt's request.
    pub(crate) fn attempt_answered(
        &mut self,
        now: Now,
        answer: Result<Response, String>,
        out: &mut Vec<Effect>,
    ) {
        let Some(mut attempt) = self.take() else {
            return;
        };
        match std::mem::replace(&mut attempt.stage, Stage::Listening) {
            Stage::Discovering(_) => match self.discovered(answer) {
                Ok(discovery) => self.proceed(attempt, &discovery, out),
                Err(words) => self.end(attempt, AuthEndedWhy::Failed, Some(words), out),
            },
            Stage::Authorizing(_) => self.device_started(now, attempt, answer, out),
            Stage::Polling {
                device_code,
                interval_ms,
                ask: Ask::Sent { at, .. },
            } => {
                self.polled(now, attempt, (device_code, interval_ms, at), answer, out);
            }
            Stage::Exchanging(_) => match answer.map(|response| oidc::token_answer(&response)) {
                Ok(TokenAnswer::Tokens(tokens)) => self.verify(attempt, tokens, out),
                Ok(TokenAnswer::Refused { error, words }) => {
                    self.end(
                        attempt,
                        AuthEndedWhy::Failed,
                        Some(words.unwrap_or(error)),
                        out,
                    );
                }
                Ok(TokenAnswer::Broken(words)) | Err(words) => {
                    self.end(attempt, AuthEndedWhy::Failed, Some(words), out);
                }
            },
            Stage::Verifying { tokens, .. } => self.verified(now, attempt, tokens, answer, out),
            Stage::Profiling {
                tokens,
                account,
                refresh,
                ..
            } => self.profiled(now, attempt, (account, refresh), &tokens, answer, out),
            stage @ (Stage::Listening
            | Stage::Waiting { .. }
            | Stage::Polling {
                ask: Ask::At(_), ..
            }) => {
                attempt.stage = stage;
                self.put(attempt);
            }
        }
    }

    fn device_started(
        &mut self,
        now: Now,
        mut attempt: Attempt,
        answer: Result<Response, String>,
        out: &mut Vec<Effect>,
    ) {
        let issuer = self.settings.issuer.clone();
        let started = answer.and_then(|response| oidc::device_start(&response, &issuer));
        let start = match started {
            Ok(start) => start,
            Err(words) => return self.end(attempt, AuthEndedWhy::Failed, Some(words), out),
        };
        let lasts = Duration::from_secs(start.expires_in);
        attempt.expires = attempt.expires.min(now.after(lasts));
        attempt.shown = Some((start.url, Some(start.user_code)));
        let interval_ms = start.interval.saturating_mul(1000);
        attempt.stage = Stage::Polling {
            device_code: start.device_code,
            interval_ms,
            ask: Ask::At(now),
        };
        self.put(attempt);
        self.answer_waiters(out);
        self.attempt_due(now, out);
    }

    fn polled(
        &mut self,
        now: Now,
        mut attempt: Attempt,
        (device_code, mut interval_ms, sent): (Secret, u64, Now),
        answer: Result<Response, String>,
        out: &mut Vec<Effect>,
    ) {
        let outcome = answer.map_or_else(TokenAnswer::Broken, |response| {
            oidc::token_answer(&response)
        });
        let (why, words) = match outcome {
            TokenAnswer::Tokens(tokens) => return self.verify(attempt, tokens, out),
            TokenAnswer::Refused { error, words } => match error.as_str() {
                "authorization_pending" | "slow_down" => {
                    if error == "slow_down" {
                        interval_ms = interval_ms.saturating_add(5000);
                    }
                    let next = sent.after(Duration::from_millis(interval_ms)).max(now);
                    attempt.stage = Stage::Polling {
                        device_code,
                        interval_ms,
                        ask: Ask::At(next),
                    };
                    self.put(attempt);
                    return self.attempt_due(now, out);
                }
                "access_denied" => (AuthEndedWhy::Denied, words),
                "expired_token" => (AuthEndedWhy::Expired, words),
                _ => (AuthEndedWhy::Failed, Some(words.unwrap_or(error))),
            },
            // The issuer's own trouble or the network's: asked again after the interval, until
            // the attempt ends.
            TokenAnswer::Broken(_) => {
                let next = sent.after(Duration::from_millis(interval_ms)).max(now);
                attempt.stage = Stage::Polling {
                    device_code,
                    interval_ms,
                    ask: Ask::At(next),
                };
                self.put(attempt);
                return self.attempt_due(now, out);
            }
        };
        self.end(attempt, why, words, out);
    }

    /// The attempt's moments: its end, and a device code's ask held to the interval.
    pub(crate) fn attempt_due(&mut self, now: Now, out: &mut Vec<Effect>) {
        let Some(mut attempt) = self.take() else {
            return;
        };
        if attempt.expires <= now {
            return self.end(attempt, AuthEndedWhy::Expired, None, out);
        }
        if let Stage::Polling {
            device_code, ask, ..
        } = &mut attempt.stage
            && matches!(ask, Ask::At(at) if *at <= now)
            && let Some(token) = self.discovery.as_ref().map(|d| d.token.clone())
        {
            let code = device_code.expose().to_owned();
            let key = attempt.secrets.dpop.clone();
            let id = self.post_proven(
                &token,
                &[
                    ("grant_type", DEVICE_GRANT),
                    ("device_code", &code),
                    ("client_id", CLIENT_ID),
                ],
                &key,
                out,
            );
            *ask = Ask::Sent { id, at: now };
        }
        self.put(attempt);
    }

    fn verify(&mut self, mut attempt: Attempt, tokens: Tokens, out: &mut Vec<Effect>) {
        let Some(jwks) = self.discovery.as_ref().map(|d| d.jwks.clone()) else {
            return self.end(attempt, AuthEndedWhy::Failed, None, out);
        };
        let id = self.get(&jwks, out);
        attempt.stage = Stage::Verifying { id, tokens };
        self.put(attempt);
    }

    fn verified(
        &mut self,
        now: Now,
        mut attempt: Attempt,
        tokens: Tokens,
        answer: Result<Response, String>,
        out: &mut Vec<Effect>,
    ) {
        let expect = Expect {
            issuer: &self.settings.issuer,
            nonce: (attempt.how == AuthHow::Browser).then(|| attempt.secrets.nonce.expose()),
            unix_ms: self.unix_ms(now),
        };
        let checked = answer
            .and_then(|keys| {
                if keys.status == 200 {
                    Ok(keys)
                } else {
                    Err(format!("the issuer answered {} for its keys", keys.status))
                }
            })
            .and_then(|keys| {
                let token = tokens
                    .id_token
                    .as_ref()
                    .ok_or("the issuer gave no ID token")?;
                jwt::verify(token.expose(), &keys.body, expect)
            });
        let (claims, refresh) = match (checked, tokens.refresh.clone()) {
            (Ok(claims), Some(refresh)) => (claims, refresh),
            (Ok(_), None) => {
                let words = Some("the issuer gave no refresh token".to_owned());
                return self.end(attempt, AuthEndedWhy::Failed, words, out);
            }
            (Err(words), _) => return self.end(attempt, AuthEndedWhy::Failed, Some(words), out),
        };
        let account = LocalixAccount {
            issuer: self.settings.issuer.as_str().to_owned(),
            subject: claims.subject,
            email: claims.email,
            email_verified: claims.email_verified,
            name: claims.name,
            login: None,
            picture: None,
        };
        // The ID token may name nothing of the person but `sub`: the profile is read at the
        // UserInfo endpoint, when the issuer offers one, before the sign-in is kept.
        match self.discovery.as_ref().and_then(|d| d.userinfo.clone()) {
            Some(endpoint) => {
                let key = attempt.secrets.dpop.clone();
                let id = self.get_proven(&endpoint, tokens.access.clone(), &key, out);
                attempt.stage = Stage::Profiling {
                    id,
                    tokens,
                    account,
                    refresh,
                };
                self.put(attempt);
            }
            None => self.signed_in(now, &attempt, (account, refresh), &tokens, None, out),
        }
    }

    /// The attempt's end in a sign-in: the browser told, the port closed, the account kept and
    /// signed in as; `unread` is why its profile could not be read, if it could not.
    pub(crate) fn signed_in(
        &mut self,
        now: Now,
        attempt: &Attempt,
        (account, refresh): (LocalixAccount, Secret),
        tokens: &Tokens,
        unread: Option<String>,
        out: &mut Vec<Effect>,
    ) {
        if let Some(page) = attempt.page {
            out.push(Effect::Page(page, SIGNED_IN));
        }
        attempt.close(out);
        let key = attempt.secrets.dpop.clone();
        out.push(Effect::Save(Some(Stored::new(
            &account,
            Some((&refresh, &key)),
        ))));
        self.ended = None;
        let relay = self.settings.relay.as_deref();
        let wall_ms = self.unix_ms(now);
        let session = Session::fresh(
            (account, refresh, key),
            tokens,
            (unread, relay),
            (now, wall_ms),
        );
        self.state = State::In(session);
    }
}
