//! The machine's requests to the issuer, numbered as they go out: a plain `GET` (discovery, the
//! keys, a picture), the revocation's form, and every request that makes or uses the grant,
//! carrying a fresh proof of the daemon's key (DPoP, RFC 9449, `dpop.rs`) made at the moment of
//! the input being handled.

use crate::dpop::{self, DpopKey};
use crate::form;
use crate::io::{Effect, HttpId, Request};
use crate::machine::Account;
use crate::secrets::Secret;

impl Account {
    /// A `GET` of `url`.
    pub(crate) fn get(&mut self, url: &str, out: &mut Vec<Effect>) -> HttpId {
        let request = Request {
            url: url.to_owned(),
            form: None,
            dpop: None,
            access: None,
        };
        self.send(request, out)
    }

    /// A `GET` of `url` carrying `token` as `Authorization: DPoP`, with a proof by `key` bound to
    /// it (the UserInfo endpoint's).
    pub(crate) fn get_proven(
        &mut self,
        url: &str,
        token: Secret,
        key: &DpopKey,
        out: &mut Vec<Effect>,
    ) -> HttpId {
        let proof = self.proof(key, "GET", url, Some(&token));
        let request = Request {
            url: url.to_owned(),
            form: None,
            dpop: Some(proof),
            access: Some(token),
        };
        self.send(request, out)
    }

    /// `pairs` posted to `url` as a form, with no proof: the revocation, which only ends.
    pub(crate) fn post(
        &mut self,
        url: &str,
        pairs: &[(&str, &str)],
        out: &mut Vec<Effect>,
    ) -> HttpId {
        let request = Request {
            url: url.to_owned(),
            form: Some(form::encode(pairs)),
            dpop: None,
            access: None,
        };
        self.send(request, out)
    }

    /// `pairs` posted to `url` as a form with a fresh proof by `key`: the device authorization
    /// and every token request. A device code asked again is proven again (a proof is taken once).
    pub(crate) fn post_proven(
        &mut self,
        url: &str,
        pairs: &[(&str, &str)],
        key: &DpopKey,
        out: &mut Vec<Effect>,
    ) -> HttpId {
        let proof = self.proof(key, "POST", url, None);
        let request = Request {
            url: url.to_owned(),
            form: Some(form::encode(pairs)),
            dpop: Some(proof),
            access: None,
        };
        self.send(request, out)
    }

    /// A proof by `key` for `htm` on `url` now, with `token`'s hash when it goes with one.
    fn proof(&mut self, key: &DpopKey, htm: &str, url: &str, token: Option<&Secret>) -> Secret {
        self.proofs += 1;
        let unix_ms = self.unix_ms(self.at);
        let jti = dpop::jti(&self.settings.run, key, unix_ms, self.proofs);
        key.proof(htm, url, unix_ms / 1000, &jti, token.map(Secret::expose))
    }

    pub(crate) fn send(&mut self, request: Request, out: &mut Vec<Effect>) -> HttpId {
        self.next_http += 1;
        let id = HttpId(self.next_http);
        out.push(Effect::Http(id, request));
        id
    }
}
