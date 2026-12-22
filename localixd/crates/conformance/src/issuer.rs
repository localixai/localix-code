//! A fake OpenID Connect issuer, as the Localix Account server speaks to the daemon: discovery, its
//! keys, the authorization code with PKCE `S256` through a loopback redirect, the device grant,
//! refresh, revocation and the UserInfo profile, every request that makes or uses a grant proven
//! by the daemon's key (DPoP, RFC 9449, `issuer/dpop.rs`) and every grant bound to that key. [`Issuer`] is the fake's state and its answers,
//! with no socket, so the daemon's simulation on a paused clock asks it directly; [`serve`] puts it
//! on a loopback port for the black-box cases, where a device code's ask is held until the person's
//! answer or a deadline, as the real server holds one.
//!
//! What a person does in a browser is a call here: [`Issuer::browser`] follows an authorization
//! address to the redirect a browser would be sent to, [`Issuer::approve`] and [`Issuer::deny`]
//! answer a device code.

mod dpop;
mod form;
mod http;
mod key;
mod proven;
mod serve;
mod token;
mod userinfo;

pub use dpop::Break;
pub use key::{claims, issuer_keys};
pub use proven::Presented;
pub use serve::{Served, serve};
pub use userinfo::Profile;

use form::{encode_query, form, get};

use rsa::PrivateKey;
use serde_json::json;

/// The account the fake signs in. It is named as a test's (a preview of the page shows it in its
/// account row), so it is never taken for a person's own.
pub const SUBJECT: &str = "person-1";
/// Its email, which the fake's ID token leaves out, as the real server's does: it is read at the
/// UserInfo endpoint.
pub const EMAIL: &str = "test@example.com";
/// Its name, at the UserInfo endpoint too.
pub const NAME: &str = "Test Account";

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

/// One sign-in of the daemon, a grant: what every token of it is given for.
#[derive(Debug, Clone)]
struct SignedIn {
    /// The account it signs in.
    subject: String,
    /// The daemon's key it is bound to (`jkt`).
    key: String,
    /// Its name, the `gid` of every access token of it: the relay knows a machine by it.
    gid: String,
}

/// The fake's state.
#[derive(Debug)]
pub struct Issuer {
    url: String,
    key: PrivateKey,
    grants: Vec<Grant>,
    /// Every device code: its code, the code a person types, its state, and the key it is bound to.
    devices: Vec<(String, String, Device, String)>,
    /// Every refresh token the fake takes, with the grant it is of: one a grant, each refresh
    /// putting its own in the place of the last.
    refresh: Vec<(String, SignedIn)>,
    /// Every access token it gave for its own endpoints, with the account and its key.
    access: Vec<(String, String, String)>,
    /// Every proof's key and `jti` taken, until its window ends: each is taken once.
    seen: Vec<(String, String, u64)>,
    /// The rule a case makes every proof break, when one does.
    broken: Option<Break>,
    /// The account the next sign-in is.
    subject: String,
    profile: Profile,
    /// The `preferred_username` and `picture` the profile names, when a test set them.
    person: Option<(String, String)>,
    /// The `name` the profile says in place of [`NAME`], when a run set one.
    name: Option<String>,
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

/// The status of a browser sent on (`/authorize`): its body is the address it goes to.
pub(crate) const FOUND: u16 = 302;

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
            seen: Vec::new(),
            broken: None,
            subject: SUBJECT.to_owned(),
            profile: Profile::Given,
            person: None,
            name: None,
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
        self.person = Some((login.to_owned(), picture.to_owned()));
    }

    /// Say `name` as the profile's `name` from now on, in place of [`NAME`]: a picture of the page
    /// (the web rig's `WEB_RIG_NAME`) shows a person's name where a test's would read as one.
    pub fn named(&mut self, name: &str) {
        self.name = Some(name.to_owned());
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

    /// The answer to `method target` with `body` (a form, for a post) and the `Authorization`
    /// and `DPoP` headers it carried, at `unix_s` seconds.
    pub fn answer(
        &mut self,
        (method, target): (&str, &str),
        body: &str,
        presented: Presented<'_>,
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
                    "dpop_signing_alg_values_supported": ["Ed25519", "EdDSA", "ES256"],
                })
                .to_string(),
            ),
            ("GET", "/jwks") => (200, key::jwks(&self.key).to_string()),
            // A person's browser on a preview: the test account approves at once, and the
            // browser goes back to the daemon's loopback port (`FOUND`: the body is where).
            ("GET", "/authorize") => match self.browser(&format!("{base}{target}")) {
                Some(back) => (FOUND, back),
                None => (400, String::new()),
            },
            ("GET", "/userinfo") => self.userinfo(presented, unix_s),
            ("POST", "/device") => {
                if get(&posted, "client_id") != Some("localixd") {
                    return (401, json!({ "error": "invalid_client" }).to_string());
                }
                let Some(jkt) = self.proven(
                    (presented.dpop, presented.again),
                    ("POST", "/device"),
                    None,
                    unix_s,
                ) else {
                    return error("invalid_dpop_proof");
                };
                let code = self.fresh("device");
                let user = format!("CODE-{}", self.next);
                self.devices
                    .push((code.clone(), user.clone(), Device::Pending, jkt));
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
            ("POST", "/token") => self.token(&posted, presented, unix_s),
            ("POST", "/revoke") => {
                let token = get(&posted, "token").unwrap_or_default().to_owned();
                self.refresh.retain(|(live, ..)| *live != token);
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
        for (_, user, state, _) in &mut self.devices {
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

/// An access token of the fake issuer at `issuer` for a page (docs/link.md, "A browser"): the
/// client `localix-web`, for the relay at `audience`, the account `subject`, lasting `lasts_s`
/// seconds from now (a case gives a short one to see a ticket end with it). `n` makes it its own.
#[must_use]
pub fn web_token(issuer: &str, audience: &str, subject: &str, lasts_s: u64, n: u64) -> String {
    let jti = format!("web-{n}");
    access_token((issuer, audience), subject, "localix-web", lasts_s, &jti)
}

/// An access token of the fake issuer for a remote MCP resource (`code-mcp`).
#[must_use]
pub fn mcp_token(
    issuer: &str,
    resource: &str,
    subject: &str,
    client_id: &str,
    lasts_s: u64,
    n: u64,
) -> String {
    let jti = format!("mcp-{n}");
    access_token((issuer, resource), subject, client_id, lasts_s, &jti)
}

/// An access token of the fake issuer at `issuer` for `audience`, named `jti`, lasting `lasts_s`
/// seconds from now.
fn access_token(
    (issuer, audience): (&str, &str),
    subject: &str,
    client: &str,
    lasts_s: u64,
    jti: &str,
) -> String {
    let now = serve::unix_s();
    let claims = json!({
        "iss": issuer, "sub": subject, "aud": audience, "client_id": client,
        "iat": now, "exp": now + lasts_s, "jti": jti,
    });
    key::sign(&key::key(), key::Typ::Access, &claims)
}
