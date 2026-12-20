//! The fakes of the issuer and the relay, answering as the case sets them and counting what they
//! were asked; the settings and the service of every case, and a whole sign-in.

use crate::ports::Clock;
use crate::service::{Ports, SessionService, Settings};
use crate::testkit::{Fake, Fakes, now_of};
use crate::upstream::{
    AuthorizeAsk, Issuer, Listed, Refreshed, Relay, Relayed, TokenFailure, Tokens, UpstreamCall,
    UserInfo,
};
use session_domain::{DeviceId, IdClaims, Life, LogoutClaims, Profile, Purpose, Seconds};
use std::future::ready;
use std::sync::Arc;
use std::sync::atomic::Ordering;

fn now_call<'a, T: Send + 'a>(value: T) -> UpstreamCall<'a, T> {
    Box::pin(ready(value))
}

impl Issuer for Fake {
    fn authorize(&self, ask: AuthorizeAsk) -> UpstreamCall<'_, Option<String>> {
        let known = self.0.discovered.load(Ordering::SeqCst) == 0;
        now_call(known.then(|| {
            format!(
                "https://id/authorize?state={}&quiet={}",
                ask.state, ask.quiet
            )
        }))
    }
    fn exchange<'a>(&'a self, code: &'a str, verifier: &'a str) -> UpstreamCall<'a, Refreshed> {
        self.0.note(format!("exchange {code} {verifier}"));
        let tokens = Tokens {
            access: String::from("at-0"),
            exp: Some(self.now().secs() + 600),
            gid: Some(String::from("grant-0")),
            expires_in: 600,
            refresh: Some(String::from("rt-0")),
            id_token: Some(String::from("id")),
        };
        now_call(if code == "bad" {
            Err(TokenFailure::Gone)
        } else {
            Ok(tokens)
        })
    }
    fn refresh<'a>(
        &'a self,
        refresh: &'a str,
        resource: Option<&'a str>,
    ) -> UpstreamCall<'a, Refreshed> {
        self.0
            .note(format!("refresh {refresh} {}", resource.unwrap_or("-")));
        let mut queue = self.0.refresh.lock().unwrap();
        now_call(if queue.is_empty() {
            Err(TokenFailure::Unavailable)
        } else {
            queue.remove(0)
        })
    }
    fn userinfo<'a>(&'a self, access: &'a str) -> UpstreamCall<'a, Option<UserInfo>> {
        self.0.note(format!("userinfo {access}"));
        now_call(self.0.userinfo.lock().unwrap().clone())
    }
    fn revoke<'a>(&'a self, refresh: &'a str) -> UpstreamCall<'a, ()> {
        self.0.note(format!("revoke {refresh}"));
        now_call(())
    }
    fn id_claims<'a>(&'a self, _token: &'a str) -> UpstreamCall<'a, Option<IdClaims>> {
        now_call(self.0.id_claims.lock().unwrap().clone())
    }
    fn logout_claims<'a>(&'a self, _token: &'a str) -> UpstreamCall<'a, Option<LogoutClaims>> {
        now_call(self.0.logout.lock().unwrap().clone())
    }
}

impl Relay for Fake {
    fn machines<'a>(&'a self, token: &'a str) -> UpstreamCall<'a, Relayed<Vec<u8>>> {
        self.0.note(format!("machines {token}"));
        now_call(Relayed::Answer(b"[]".to_vec()))
    }
    fn log<'a>(&'a self, token: &'a str, after: &'a str) -> UpstreamCall<'a, Relayed<Vec<u8>>> {
        self.0.note(format!("log {token} {after}"));
        now_call(Relayed::Refused(400))
    }
    fn ticket<'a>(
        &'a self,
        token: &'a str,
        _purpose: &'a Purpose,
    ) -> UpstreamCall<'a, Relayed<(String, u64)>> {
        self.0.note(format!("ticket {token}"));
        now_call(
            self.0
                .relay
                .lock()
                .unwrap()
                .clone()
                .unwrap_or(Relayed::Unreachable),
        )
    }
    fn renew<'a>(&'a self, token: &'a str, device: &'a DeviceId) -> UpstreamCall<'a, Relayed<u64>> {
        self.0.note(format!("renew {token} {}", device.as_str()));
        now_call(Relayed::Answer(4242))
    }
    /// The list at revision `r1`; asked to wait on `r1`, unchanged.
    fn computers<'a>(
        &'a self,
        token: &'a str,
        wait: Option<&'a str>,
    ) -> UpstreamCall<'a, Relayed<Listed>> {
        self.0
            .note(format!("computers {token} {}", wait.unwrap_or("-")));
        let body = (wait != Some("r1")).then(|| b"[]".to_vec());
        now_call(Relayed::Answer(Listed {
            revision: Some(String::from("r1")),
            body,
        }))
    }
    fn forget<'a>(&'a self, token: &'a str, device: &'a DeviceId) -> UpstreamCall<'a, Relayed<()>> {
        self.0.note(format!("forget {token} {}", device.as_str()));
        let set = self.0.forget.lock().unwrap().clone();
        now_call(set.unwrap_or(Relayed::Answer(())))
    }
}

/// The settings of every case: a flow of 600 s, a session idle 1000 s, max 5000 s, profile 50 s.
pub(crate) fn settings() -> Settings {
    Settings {
        issuer: String::from("https://id"),
        client: String::from("code-web"),
        relay: String::from("https://code/relay"),
        flow: Seconds::new(600),
        life: Life {
            idle: Seconds::new(1000),
            max: Seconds::new(5000),
        },
        profile: Seconds::new(50),
        lease: Seconds::new(30),
    }
}

/// A service on fresh fakes at time 1000, and the fakes.
pub(crate) fn service() -> (SessionService, Arc<Fakes>) {
    let fakes = Arc::new(Fakes::default());
    fakes.now.store(1000, Ordering::SeqCst);
    let f = Arc::new(Fake(Arc::clone(&fakes)));
    let ports = Ports {
        clock: Arc::clone(&f) as _,
        random: Arc::clone(&f) as _,
        digests: Arc::clone(&f) as _,
        sealer: Arc::clone(&f) as _,
        store: Arc::clone(&f) as _,
        issuer: Arc::clone(&f) as _,
        relay: Arc::clone(&f) as _,
    };
    let service = SessionService::new(ports, settings()).with_events(f);
    (service, fakes)
}

/// Tokens as the issuer answers a refresh: access `at`, refresh `rt`, lasting 600 s from `now`.
#[expect(
    clippy::unnecessary_wraps,
    reason = "the refresh queue holds answers, good and bad"
)]
pub(crate) fn tokens(at: &str, rt: &str, now: u64) -> Refreshed {
    Ok(Tokens {
        access: at.to_owned(),
        exp: Some(now + 600),
        gid: Some(String::from("grant-test")),
        expires_in: 600,
        refresh: Some(rt.to_owned()),
        id_token: None,
    })
}

/// The ID token's claims and UserInfo of a good sign-in of `ada` in the issuer's session `s1`.
pub(crate) fn good_issuer(fakes: &Fakes, nonce: &str) {
    *fakes.id_claims.lock().unwrap() = Some(IdClaims {
        iss: Some(String::from("https://id")),
        aud: vec![String::from("code-web")],
        azp: None,
        sub: Some(String::from("ada")),
        sid: Some(String::from("s1")),
        nonce: Some(nonce.to_owned()),
        exp: Some(2000),
    });
    let profile = Profile {
        name: Some(String::from("Ada")),
        ..Profile::default()
    };
    *fakes.userinfo.lock().unwrap() = Some(UserInfo {
        sub: String::from("ada"),
        profile,
    });
}

/// A whole sign-in: started, the issuer's good answer, the callback; the session's cookie.
pub(crate) fn signed_in(s: &SessionService, fakes: &Fakes) -> String {
    let started = now_of(s.start(session_domain::SignInAsk::read(None, None, Some("/m"))))
        .unwrap()
        .unwrap();
    let flow = fakes
        .flows
        .lock()
        .unwrap()
        .values()
        .next()
        .cloned()
        .unwrap();
    good_issuer(fakes, &flow.nonce);
    let ask = crate::CallbackAsk {
        state: Some(flow.state),
        code: Some(String::from("c")),
        error: None,
        iss: None,
    };
    let landing = now_of(s.callback(Some(&started.cookie), ask, None)).unwrap();
    landing.session.unwrap().0
}
