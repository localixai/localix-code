//! A sign-out: the sign-in is forgotten here first, then the issuer is asked to revoke the
//! refresh token (RFC 7009), its revocation endpoint discovered first when it is not known yet,
//! and the answer says whether it did. A sign-out never waits on the network for the forgetting.

use localixd_contracts::ext::account::{AuthEndedWhy, AuthSignOutResult, CLIENT_ID};

use crate::io::{Answer, CallId, Effect, HttpId, Response};
use crate::machine::{Account, State};
use crate::oidc::Discovery;
use crate::secrets::Secret;

/// A sign-out's revocation in flight.
#[derive(Debug)]
pub(crate) struct Revoke {
    call: CallId,
    token: Secret,
    step: HttpId,
    discovering: bool,
}

impl Revoke {
    pub(crate) fn waits(&self, id: HttpId) -> bool {
        self.step == id
    }
}

impl Account {
    pub(crate) fn sign_out(&mut self, call: CallId, out: &mut Vec<Effect>) {
        if let Some(attempt) = self.take() {
            self.end(attempt, AuthEndedWhy::Cancelled, None, out);
        }
        let had = std::mem::replace(
            &mut self.state,
            State::Out {
                needs: None,
                attempt: None,
            },
        );
        out.push(Effect::Save(None));
        let State::In(session) = had else {
            let words = "no sign-in was kept, so there was nothing to revoke".to_owned();
            return out.push(signed_out(call, false, Some(words)));
        };
        let token = session.refresh;
        let (step, discovering) = match self.discovery_or_ask(out) {
            Ok(Discovery {
                revocation: Some(endpoint),
                ..
            }) => (revoke(self, &endpoint, &token, out), false),
            Ok(_) => {
                let words =
                    "the issuer offers no revocation; signed out on this machine".to_owned();
                return out.push(signed_out(call, false, Some(words)));
            }
            Err(id) => (id, true),
        };
        self.revokes.push(Revoke {
            call,
            token,
            step,
            discovering,
        });
    }

    pub(crate) fn revoke_answered(
        &mut self,
        at: usize,
        answer: Result<Response, String>,
        out: &mut Vec<Effect>,
    ) {
        let mut revoking = self.revokes.swap_remove(at);
        if revoking.discovering {
            let endpoint = self
                .discovered(answer)
                .map(|discovery| discovery.revocation);
            let words = match endpoint {
                Ok(Some(endpoint)) => {
                    revoking.step = revoke(self, &endpoint, &revoking.token, out);
                    revoking.discovering = false;
                    return self.revokes.push(revoking);
                }
                Ok(None) => "the issuer offers no revocation".to_owned(),
                Err(words) => words,
            };
            let words = format!("{words}; signed out on this machine");
            return out.push(signed_out(revoking.call, false, Some(words)));
        }
        // RFC 7009 section 2.2: 200 whether or not the token was still valid.
        let answer = match answer {
            Ok(response) if response.status == 200 => signed_out(revoking.call, true, None),
            Ok(response) => {
                let words = format!(
                    "the issuer answered {}; signed out on this machine",
                    response.status
                );
                signed_out(revoking.call, false, Some(words))
            }
            Err(error) => {
                let words = format!(
                    "the issuer could not be reached ({error}); signed out on this machine"
                );
                signed_out(revoking.call, false, Some(words))
            }
        };
        out.push(answer);
    }
}

fn revoke(account: &mut Account, endpoint: &str, token: &Secret, out: &mut Vec<Effect>) -> HttpId {
    let pairs = [
        ("token", token.expose()),
        ("token_type_hint", "refresh_token"),
        ("client_id", CLIENT_ID),
    ];
    account.post(endpoint, &pairs, out)
}

fn signed_out(call: CallId, revoked: bool, message: Option<String>) -> Effect {
    Effect::Answer(
        call,
        Answer::SignedOut(AuthSignOutResult {
            revoked,
            message,
            meta: None,
        }),
    )
}
