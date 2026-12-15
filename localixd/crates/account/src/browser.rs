//! A browser attempt's steps (RFC 8252 section 7.3): the loopback port opened becomes the
//! redirect the authorization address carries, with PKCE's challenge, `state` and `nonce`; the
//! browser's return is held to `state` (and to `iss` when it carries one, RFC 9207) before its
//! code is exchanged with the verifier. A return that is not this attempt's is shown so and
//! changes nothing: a page another site sends to the port cannot end the attempt.

use localixd_contracts::ext::account::{AttemptId, AuthEndedWhy, CLIENT_ID};

use crate::attempt::{Attempt, Stage};
use crate::form;
use crate::io::{Effect, Page, PageId};
use crate::machine::Account;
use crate::secrets::challenge;
use crate::steps::SCOPE;

const NOT_WAITING: Page = Page {
    status: 404,
    heading: "Sign-in is no longer waiting",
    text: "Start it again from Localix.",
};
const NOT_THIS: Page = Page {
    status: 400,
    heading: "Not this sign-in's answer",
    text: "This is not the answer the sign-in waits for. Start it again from Localix.",
};

impl Account {
    pub(crate) fn listening(
        &mut self,
        which: &AttemptId,
        port: Result<u16, String>,
        out: &mut Vec<Effect>,
    ) {
        let waiting = self.attempt().is_some_and(|a| &a.secrets.attempt == which);
        let Some(mut attempt) = self
            .take_if(which)
            .filter(|a| matches!(a.stage, Stage::Listening))
        else {
            if port.is_ok() && !waiting {
                out.push(Effect::Unlisten(which.clone()));
            }
            return;
        };
        let port = match port {
            Ok(port) => port,
            Err(error) => {
                let words = format!("no loopback port could be opened: {error}");
                return self.end(attempt, AuthEndedWhy::Failed, Some(words), out);
            }
        };
        let Some(discovery) = self.discovery.clone() else {
            return self.end(attempt, AuthEndedWhy::Failed, None, out);
        };
        let redirect = format!("http://127.0.0.1:{port}/callback");
        let url = form::with_query(
            &discovery.authorization,
            &[
                ("response_type", "code"),
                ("client_id", CLIENT_ID),
                ("redirect_uri", &redirect),
                ("scope", SCOPE),
                ("state", attempt.secrets.state.expose()),
                ("nonce", attempt.secrets.nonce.expose()),
                (
                    "code_challenge",
                    &challenge(attempt.secrets.verifier.expose()),
                ),
                ("code_challenge_method", "S256"),
            ],
        );
        attempt.shown = Some((url, None));
        attempt.stage = Stage::Waiting { redirect };
        self.put(attempt);
        self.answer_waiters(out);
    }

    pub(crate) fn callback(
        &mut self,
        which: &AttemptId,
        page: PageId,
        params: &[(String, String)],
        out: &mut Vec<Effect>,
    ) {
        let param = |name: &str| {
            params
                .iter()
                .find(|(key, _)| key == name)
                .map(|(_, value)| value.as_str())
        };
        let Some(attempt) = self.take_if(which) else {
            return out.push(Effect::Page(page, NOT_WAITING));
        };
        let Stage::Waiting { redirect } = &attempt.stage else {
            self.put(attempt);
            return out.push(Effect::Page(page, NOT_WAITING));
        };
        let from_issuer = param("iss").is_none_or(|iss| iss == self.settings.issuer.as_str());
        if param("state") != Some(attempt.secrets.state.expose()) || !from_issuer {
            self.put(attempt);
            return out.push(Effect::Page(page, NOT_THIS));
        }
        let (Some(code), None) = (param("code"), param("error")) else {
            let why = if param("error") == Some("access_denied") {
                AuthEndedWhy::Denied
            } else {
                AuthEndedWhy::Failed
            };
            let words = param("error_description")
                .or(param("error"))
                .map(str::to_owned);
            return self.end(
                Attempt {
                    page: Some(page),
                    ..attempt
                },
                why,
                words,
                out,
            );
        };
        let Some(token) = self.discovery.as_ref().map(|d| d.token.clone()) else {
            self.put(attempt);
            return out.push(Effect::Page(page, NOT_WAITING));
        };
        let key = attempt.secrets.dpop.clone();
        let id = self.post_proven(
            &token,
            &[
                ("grant_type", "authorization_code"),
                ("code", code),
                ("redirect_uri", redirect),
                ("client_id", CLIENT_ID),
                ("code_verifier", attempt.secrets.verifier.expose()),
            ],
            &key,
            out,
        );
        self.put(Attempt {
            stage: Stage::Exchanging(id),
            page: Some(page),
            ..attempt
        });
    }
}
