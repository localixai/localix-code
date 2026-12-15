//! The account's profile, read at the issuer's UserInfo endpoint with the access token (OpenID
//! Connect Core 1.0 section 5.3): an issuer may put nothing of the person in the ID token but
//! `sub`, so the email and the name come from here. It is read once at a sign-in, before the
//! sign-in is kept, and again after each refresh. Its `sub` must be the ID token's (section
//! 5.3.2): at a sign-in a mismatch fails the sign-in; later it changes nothing. A profile that
//! cannot be read never undoes a sign-in: the account is kept with what is known, the snapshot's
//! problem says so, and the next refresh asks again. What the ID token said is kept where the
//! profile says nothing.

use localixd_contracts::ext::account::{AuthEndedWhy, LocalixAccount};
use localixd_contracts::time::Now;
use serde::Deserialize;
use serde_json::Value;

use crate::attempt::Attempt;
use crate::io::{Effect, Response};
use crate::machine::{Account, State};
use crate::oidc::Tokens;
use crate::secrets::Secret;
use crate::stored::Stored;

/// What the UserInfo endpoint said of the person.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Profile {
    /// `sub`: the account it is about.
    pub subject: String,
    /// `email`, when given.
    pub email: Option<String>,
    /// `email_verified`, when given.
    pub email_verified: Option<bool>,
    /// `name`, when given.
    pub name: Option<String>,
    /// `preferred_username`, when given.
    pub login: Option<String>,
    /// `picture`: the address of the person's picture, when given (`picture.rs`).
    pub picture: Option<String>,
}

#[derive(Deserialize)]
struct RawProfile {
    sub: String,
    email: Option<String>,
    email_verified: Option<Value>,
    name: Option<String>,
    preferred_username: Option<String>,
    picture: Option<String>,
}

/// The profile in the UserInfo endpoint's `response`.
///
/// # Errors
/// Why it is not one: a status other than 200 (a 401 for an access token it no longer takes),
/// or a body that is not a JSON object with a `sub`. The words name the place alone, never a
/// value read there.
pub fn userinfo(response: &Response) -> Result<Profile, String> {
    if response.status != 200 {
        return Err(format!("the issuer answered {}", response.status));
    }
    let raw: RawProfile = serde_json::from_slice(&response.body).map_err(|error| {
        let what = match error.classify() {
            serde_json::error::Category::Io | serde_json::error::Category::Eof => "cut short",
            serde_json::error::Category::Syntax => "not JSON",
            serde_json::error::Category::Data => "not a profile",
        };
        format!(
            "its answer is {what} at line {}, column {}",
            error.line(),
            error.column()
        )
    })?;
    Ok(Profile {
        subject: raw.sub,
        email: raw.email,
        email_verified: verified(raw.email_verified.as_ref()),
        name: raw.name,
        login: raw.preferred_username,
        picture: raw.picture,
    })
}

/// `email_verified` read as a boolean: `true` or `false`, or those words in a string, which
/// some issuers send; anything else as unsaid.
pub(crate) fn verified(value: Option<&Value>) -> Option<bool> {
    match value? {
        Value::Bool(said) => Some(*said),
        Value::String(word) => word.parse().ok(),
        Value::Null | Value::Number(_) | Value::Array(_) | Value::Object(_) => None,
    }
}

/// `account` with what `profile` says; what it leaves out stays as it was. The picture is
/// fetched apart (`picture.rs`): the one kept stays until another is.
fn merged(account: &LocalixAccount, profile: Profile) -> LocalixAccount {
    LocalixAccount {
        issuer: account.issuer.clone(),
        subject: account.subject.clone(),
        email: profile.email.or_else(|| account.email.clone()),
        email_verified: profile.email_verified.or(account.email_verified),
        name: profile.name.or_else(|| account.name.clone()),
        login: profile.login.or_else(|| account.login.clone()),
        picture: account.picture.clone(),
    }
}

/// The profile in `answer`, held to `subject`: inside, why it could not be read, if it could not.
fn read(
    answer: Result<Response, String>,
    subject: &str,
) -> Result<Result<Profile, String>, Mismatch> {
    match answer.and_then(|response| userinfo(&response)) {
        Ok(profile) if profile.subject == subject => Ok(Ok(profile)),
        Ok(_) => Err(Mismatch),
        Err(why) => Ok(Err(format!(
            "the account's profile could not be read: {why}"
        ))),
    }
}

/// The picture's fetch answered: kept and told when it is one taken (`picture.rs`); otherwise
/// the one kept stays, and the next profile that names an address asks again.
fn picture_kept(answer: Result<Response, String>) -> Option<String> {
    let response = answer.ok()?;
    if response.status != 200 {
        return None;
    }
    crate::picture::data_url(&response.body).ok()
}

/// The profile named another account than the ID token (`sub`).
struct Mismatch;

const MISMATCH: &str = "the issuer's profile names another account than its ID token (sub)";

impl Account {
    /// The profile asked with the session's access token, when the issuer offers UserInfo.
    pub(crate) fn ask_profile(&mut self, out: &mut Vec<Effect>) {
        let Some(endpoint) = self.discovery.as_ref().and_then(|d| d.userinfo.clone()) else {
            return;
        };
        let State::In(session) = &self.state else {
            return;
        };
        let Some(token) = session.access().cloned() else {
            return;
        };
        let key = session.key.clone();
        let id = self.get_proven(&endpoint, token, &key, out);
        self.with_session(|session| session.profiling = Some(id));
    }

    /// The profile asked after a refresh answered: the account and `account.json` take what it
    /// says, or the snapshot says why it could not be read.
    pub(crate) fn profile_answered(
        &mut self,
        answer: Result<Response, String>,
        out: &mut Vec<Effect>,
    ) {
        let mut kept = None;
        let mut picture = None;
        self.with_session(|session| {
            session.profiling = None;
            match read(answer, &session.account.subject) {
                Ok(Ok(profile)) => {
                    session.unread = None;
                    picture.clone_from(&profile.picture);
                    let account = merged(&session.account, profile);
                    if account != session.account {
                        session.account = account;
                        kept = Some(Stored::new(
                            &session.account,
                            Some((&session.refresh, &session.key)),
                        ));
                    }
                }
                Ok(Err(why)) => session.unread = Some(why),
                Err(Mismatch) => session.unread = Some(MISMATCH.to_owned()),
            }
        });
        if let Some(stored) = kept {
            out.push(Effect::Save(Some(stored)));
        }
        self.ask_picture(picture, out);
    }

    /// The profile asked at a sign-in answered: signed in with it, or with the ID token's
    /// claims alone when it could not be read; a profile of another account fails the attempt.
    pub(crate) fn profiled(
        &mut self,
        now: Now,
        attempt: Attempt,
        (account, refresh): (LocalixAccount, Secret),
        tokens: &Tokens,
        answer: Result<Response, String>,
        out: &mut Vec<Effect>,
    ) {
        match read(answer, &account.subject) {
            Ok(Ok(profile)) => {
                let picture = profile.picture.clone();
                let account = merged(&account, profile);
                self.signed_in(now, &attempt, (account, refresh), tokens, None, out);
                self.ask_picture(picture, out);
            }
            Ok(Err(why)) => {
                self.signed_in(now, &attempt, (account, refresh), tokens, Some(why), out);
            }
            Err(Mismatch) => {
                let words = Some(MISMATCH.to_owned());
                self.end(attempt, AuthEndedWhy::Failed, words, out);
            }
        }
    }
}

impl Account {
    /// The picture at `address` fetched, when it is one the daemon fetches and not the one this
    /// run fetched last.
    fn ask_picture(&mut self, address: Option<String>, out: &mut Vec<Effect>) {
        let Some(address) = address.filter(|address| crate::picture::fetched_from(address)) else {
            return;
        };
        let State::In(session) = &self.state else {
            return;
        };
        if session.picture_from.as_deref() == Some(address.as_str()) || session.picturing.is_some()
        {
            return;
        }
        let id = self.get(&address, out);
        self.with_session(|session| {
            session.picturing = Some(id);
            session.picture_from = Some(address);
        });
    }

    /// The picture's fetch answered: the account and `account.json` take it when it is one taken
    /// and another than the one kept.
    pub(crate) fn picture_answered(
        &mut self,
        answer: Result<Response, String>,
        out: &mut Vec<Effect>,
    ) {
        let picture = picture_kept(answer);
        let mut kept = None;
        self.with_session(|session| {
            session.picturing = None;
            if picture.is_some() && picture != session.account.picture {
                session.account.picture = picture;
                kept = Some(Stored::new(
                    &session.account,
                    Some((&session.refresh, &session.key)),
                ));
            } else if picture.is_none() {
                // Not taken: a later profile may ask again.
                session.picture_from = None;
            }
        });
        if let Some(stored) = kept {
            out.push(Effect::Save(Some(stored)));
        }
    }
}
