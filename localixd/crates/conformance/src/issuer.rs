//! A fake OpenID Connect issuer, as the Localix Account server speaks to the daemon: discovery, its
//! keys, the authorization code with PKCE `S256` through a loopback redirect, the device grant,
//! refresh, revocation and the UserInfo profile. [`Issuer`] is the fake's state and its answers,
//! with no socket, so the daemon's simulation on a paused clock asks it directly; [`serve`] puts it
//! on a loopback port for the black-box cases, where a device code's ask is held until the person's
//! answer or a deadline, as the real server holds one.
//!
//! What a person does in a browser is a call here: [`Issuer::browser`] follows an authorization
//! address to the redirect a browser would be sent to, [`Issuer::approve`] and [`Issuer::deny`]
//! answer a device code.

mod form;
mod key;
mod serve;
mod token;
mod userinfo;

pub use key::claims;
pub use serve::{Served, serve};
pub use userinfo::Profile;

use form::{encode_query, form, get};

use rsa::PrivateKey;
use serde_json::json;

/// The account the fake signs in.
pub const SUBJECT: &str = "person-1";
/// Its email, which the fake's ID token leaves out, as the real server's does: it is read at the
/// UserInfo endpoint.
pub const EMAIL: &str = "person@example.com";
/// Its name, at the UserInfo endpoint too.
pub const NAME: &str = "Person One";

/// What of the person an ID token names.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum IdToken {
    /// `sub` alone, as the real server's.
    SubOnly,
    /// The email too.
    WithEmail,
}

/// A device code's state.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Device {
    /// The person has not answered.
    Pending,
    /// The person approved.
    Approved,
    /// The person declined.
    Denied,
}

#[derive(Debug)]
struct Grant {
    code: String,
    redirect: String,
    challenge: String,
    nonce: Option<String>,
}

/// The fake's state.
#[derive(Debug)]
pub struct Issuer {
    url: String,
    key: PrivateKey,
    grants: Vec<Grant>,
    devices: Vec<(String, String, Device)>,
    /// Every refresh token the fake takes, with the account it signs in.
    refresh: Vec<(String, String)>,
    /// Every access token it gave for its own endpoints, with the account.
    access: Vec<(String, String)>,
    /// The account the next sign-in is.
    subject: String,
    profile: Profile,
    /// The `preferred_username` and `picture` the profile names, when a test set them.
    person: (Option<String>, Option<String>),
    id_token: IdToken,
    next: u64,
    refuse_refresh: bool,
    slow_down: bool,
    down: bool,
    asked: Vec<String>,
}

fn error(code: &str) -> (u16, String) {
    (400, json!({ "error": code }).to_string())
}

impl Issuer {
    /// A fake issuer whose address is `url` (`http://127.0.0.1:<port>`).
    #[must_use]
    pub fn new(url: &str) -> Self {
        Self {
            url: url.to_owned(),
            key: key::key(),
            grants: Vec::new(),
            devices: Vec::new(),
            refresh: Vec::new(),
            access: Vec::new(),
            subject: SUBJECT.to_owned(),
            profile: Profile::Given,
            person: (None, None),
            id_token: IdToken::SubOnly,
            next: 0,
            refuse_refresh: false,
            slow_down: false,
            down: false,
            asked: Vec::new(),
        }
    }

    /// Sign in `subject` from now on: another person's account, for a case with two.
    pub fn sign_in_as(&mut self, subject: &str) {
        subject.clone_into(&mut self.subject);
    }

    /// Refuse every refresh token (`invalid_grant`), as after the person revoked the sign-in.
    pub fn refuse_refresh(&mut self) {
        self.refuse_refresh = true;
    }

    /// What the UserInfo endpoint answers from now on.
    pub fn profile(&mut self, profile: Profile) {
        self.profile = profile;
    }

    /// Name `login` (`preferred_username`) and the picture's address `picture` in the profile
    /// from now on.
    pub fn person(&mut self, login: &str, picture: &str) {
        self.person = (Some(login.to_owned()), Some(picture.to_owned()));
    }

    /// Put the email (verified, said as the string `"true"`, as some issuers do) in the ID
    /// tokens from now on, as an issuer that does not leave the profile to UserInfo.
    pub fn claims_in_id_token(&mut self) {
        self.id_token = IdToken::WithEmail;
    }

    /// Answer `slow_down` to the next device ask.
    pub fn slow_down(&mut self) {
        self.slow_down = true;
    }

    /// Answer nothing from now on (the served fake closes every connection): the issuer is down.
    pub fn go_down(&mut self) {
        self.down = true;
    }

    /// Whether the issuer is down.
    #[must_use]
    pub fn is_down(&self) -> bool {
        self.down
    }

    /// Every request asked so far, as `METHOD path` (and a token post's grant type).
    #[must_use]
    pub fn asked(&self) -> &[String] {
        &self.asked
    }

    /// The last request asked forgotten: a held ask is counted once, when answered.
    pub(crate) fn unask(&mut self) {
        self.asked.pop();
    }

    /// The issuer's address.
    #[must_use]
    pub fn url(&self) -> &str {
        &self.url
    }

    fn fresh(&mut self, what: &str) -> String {
        self.next += 1;
        format!("{what}-{}", self.next)
    }

    /// The answer to `method target` with `body` (a form, for a post) and the bearer token a
    /// `GET` carried, at `unix_s` seconds.
    pub fn answer(
        &mut self,
        (method, target): (&str, &str),
        body: &str,
        bearer: Option<&str>,
        unix_s: u64,
    ) -> (u16, String) {
        let path = target.split('?').next().unwrap_or(target);
        let posted = form(body);
        let grant =
            get(&posted, "grant_type").map_or_else(String::new, |grant| format!(" {grant}"));
        let grant = match get(&posted, "resource") {
            Some(resource) => format!("{grant} for {resource}"),
            None => grant,
        };
        self.asked.push(format!("{method} {path}{grant}"));
        let base = self.url.clone();
        match (method, path) {
            ("GET", "/.well-known/openid-configuration") => (
                200,
                json!({
                    "issuer": base,
                    "authorization_endpoint": format!("{base}/authorize"),
                    "token_endpoint": format!("{base}/token"),
                    "device_authorization_endpoint": format!("{base}/device"),
                    "revocation_endpoint": format!("{base}/revoke"),
                    "jwks_uri": format!("{base}/jwks"),
                    "userinfo_endpoint": format!("{base}/userinfo"),
                    "response_types_supported": ["code"],
                    "code_challenge_methods_supported": ["S256"],
                    "id_token_signing_alg_values_supported": ["RS256"],
                })
                .to_string(),
            ),
            ("GET", "/jwks") => (200, key::jwks(&self.key).to_string()),
            ("GET", "/userinfo") => self.userinfo(bearer),
            ("POST", "/device") => {
                let code = self.fresh("device");
                let user = format!("CODE-{}", self.next);
                self.devices
                    .push((code.clone(), user.clone(), Device::Pending));
                (
                    200,
                    json!({
                        "device_code": code,
                        "user_code": user,
                        "verification_uri": format!("{base}/activate"),
                        "verification_uri_complete": format!("{base}/activate?user_code={user}"),
                        "expires_in": 600,
                        "interval": 5,
                    })
                    .to_string(),
                )
            }
            ("POST", "/token") => self.token(&posted, unix_s),
            ("POST", "/revoke") => {
                let token = get(&posted, "token").unwrap_or_default().to_owned();
                self.refresh.retain(|(live, _)| *live != token);
                (200, String::new())
            }
            _ => (404, String::new()),
        }
    }

    /// Where a browser that opened `authorize` (an authorization address the daemon gave) is
    /// sent back: the redirect with a code and the `state` it came with; `None` when the address
    /// is not this issuer's or lacks what a code needs.
    pub fn browser(&mut self, authorize: &str) -> Option<String> {
        let query = authorize.strip_prefix(&format!("{}/authorize?", self.url))?;
        let asked = form(query);
        let redirect = get(&asked, "redirect_uri")?.to_owned();
        if get(&asked, "client_id") != Some("localixd")
            || get(&asked, "code_challenge_method") != Some("S256")
        {
            return None;
        }
        let code = self.fresh("code");
        self.grants.push(Grant {
            code: code.clone(),
            redirect: redirect.clone(),
            challenge: get(&asked, "code_challenge")?.to_owned(),
            nonce: get(&asked, "nonce").map(str::to_owned),
        });
        let state = encode_query(get(&asked, "state")?);
        Some(format!(
            "{redirect}?code={code}&state={state}&iss={}",
            encode_query(&self.url)
        ))
    }

    /// The person approves the device code `user_code`.
    pub fn approve(&mut self, user_code: &str) {
        self.answer_device(user_code, Device::Approved);
    }

    /// The person declines the device code `user_code`.
    pub fn deny(&mut self, user_code: &str) {
        self.answer_device(user_code, Device::Denied);
    }

    fn answer_device(&mut self, user_code: &str, answer: Device) {
        for (_, user, state) in &mut self.devices {
            if user == user_code {
                *state = answer;
            }
        }
    }

    /// How many refresh tokens the fake still takes.
    #[must_use]
    pub fn live_refresh_tokens(&self) -> usize {
        self.refresh.len()
    }
}
