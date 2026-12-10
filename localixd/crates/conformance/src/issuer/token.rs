//! The fake's token endpoint: the authorization code with PKCE, the device grant and refresh. A
//! refresh that names a `resource` (RFC 8707) answers an access token for that service alone, a
//! JWT whose `aud` is the resource, and keeps the refresh token as it was, as the Localix Account
//! server does for the relay; a refresh without one rotates the refresh token, as OAuth 2.1 asks
//! of a public client's.

use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use localixd_contracts::wire::base64::encode_url;

use super::form::get;
use super::{IdToken, Issuer, error, key};

/// How long the fake's access tokens last, in seconds.
const LASTS_S: u64 = 3600;

impl Issuer {
    pub(super) fn token(&mut self, posted: &[(String, String)], unix_s: u64) -> (u16, String) {
        if get(posted, "client_id") != Some("localixd") {
            return (401, json!({ "error": "invalid_client" }).to_string());
        }
        match get(posted, "grant_type") {
            Some("authorization_code") => {
                let code = get(posted, "code").unwrap_or_default();
                let Some(at) = self.grants.iter().position(|grant| grant.code == code) else {
                    return error("invalid_grant");
                };
                let grant = self.grants.swap_remove(at);
                let verifier = get(posted, "code_verifier").unwrap_or_default();
                let proved = encode_url(&Sha256::digest(verifier.as_bytes())) == grant.challenge;
                if !proved || get(posted, "redirect_uri") != Some(grant.redirect.as_str()) {
                    return error("invalid_grant");
                }
                self.tokens(grant.nonce.as_deref(), unix_s)
            }
            Some("urn:ietf:params:oauth:grant-type:device_code") => self.device(posted, unix_s),
            Some("refresh_token") => self.refreshed(posted, unix_s),
            _ => error("unsupported_grant_type"),
        }
    }

    fn device(&mut self, posted: &[(String, String)], unix_s: u64) -> (u16, String) {
        let code = get(posted, "device_code").unwrap_or_default();
        if std::mem::take(&mut self.slow_down) {
            return error("slow_down");
        }
        let state = (self.devices.iter())
            .find(|(device, ..)| device == code)
            .map(|(.., state)| *state);
        match state {
            Some(super::Device::Pending) => error("authorization_pending"),
            Some(super::Device::Denied) => error("access_denied"),
            Some(super::Device::Approved) => {
                self.devices.retain(|(device, ..)| device != code);
                self.tokens(None, unix_s)
            }
            None => error("expired_token"),
        }
    }

    fn refreshed(&mut self, posted: &[(String, String)], unix_s: u64) -> (u16, String) {
        let token = get(posted, "refresh_token").unwrap_or_default();
        let held = (self.refresh.iter()).find(|(live, _)| live == token);
        let Some(subject) = held.map(|(_, subject)| subject.clone()) else {
            return error("invalid_grant");
        };
        if self.refuse_refresh {
            return error("invalid_grant");
        }
        if let Some(resource) = get(posted, "resource") {
            if !(resource.starts_with("https://") || resource.starts_with("http://")) {
                return error("invalid_target");
            }
            // `jti` makes each token its own, as an issuer's are: two machines of one person
            // signed in within a second hold two tokens, and the relay tells them apart.
            let claims = json!({
                "iss": self.url, "sub": subject, "aud": resource, "client_id": "localixd",
                "iat": unix_s, "exp": unix_s + LASTS_S, "jti": self.fresh("jti"),
            });
            let access = key::sign(&self.key, &claims);
            let answer = json!({ "access_token": access, "token_type": "Bearer",
                                 "expires_in": LASTS_S });
            return (200, answer.to_string());
        }
        // Rotated, as OAuth 2.1 asks of a public client's refresh token: the old one is spent.
        self.refresh.retain(|(live, _)| live != token);
        let (access, refresh) = (self.fresh("access"), self.fresh("refresh"));
        self.refresh.push((refresh.clone(), subject.clone()));
        self.access.push((access.clone(), subject));
        let answer = json!({ "access_token": access, "token_type": "Bearer",
                             "expires_in": LASTS_S, "refresh_token": refresh });
        (200, answer.to_string())
    }

    fn tokens(&mut self, nonce: Option<&str>, unix_s: u64) -> (u16, String) {
        let access = self.fresh("access");
        let refresh = self.fresh("refresh");
        self.refresh.push((refresh.clone(), self.subject.clone()));
        self.access.push((access.clone(), self.subject.clone()));
        let mut claims = json!({
            "iss": self.url, "sub": self.subject, "aud": "localixd", "iat": unix_s,
            "exp": unix_s + 300,
        });
        if let Value::Object(map) = &mut claims {
            if let Some(nonce) = nonce {
                map.insert("nonce".to_owned(), Value::from(nonce));
            }
            if self.id_token == IdToken::WithEmail {
                map.insert("email".to_owned(), Value::from(super::EMAIL));
                map.insert("email_verified".to_owned(), Value::from("true"));
            }
        }
        let id_token = key::sign(&self.key, &claims);
        let answer = json!({
            "access_token": access, "token_type": "Bearer", "expires_in": LASTS_S,
            "refresh_token": refresh, "id_token": id_token,
        });
        (200, answer.to_string())
    }
}
