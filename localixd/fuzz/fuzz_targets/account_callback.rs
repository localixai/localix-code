//! A browser at the loopback port of a sign-in waiting for its answer (V5): any query as the
//! callback's parameters. Nothing panics, the browser is answered at once unless its code was
//! sent on (then when the sign-in ends), and the code goes to
//! the issuer only with the attempt's own `state` (RFC 6749 section 10.12): a page that is not
//! the answer the sign-in waits for never spends it.

#![no_main]

use libfuzzer_sys::fuzz_target;
use localixd_account::{Account, CallId, Effect, Input, PageId, Response, Seed, Settings};
use localixd_contracts::ext::account::{AuthHow, Issuer};
use localixd_contracts::time::Now;

const DISCOVERY: &str = r#"{"issuer":"https://platform.localix.ai",
"authorization_endpoint":"https://platform.localix.ai/authorize",
"token_endpoint":"https://platform.localix.ai/token",
"jwks_uri":"https://platform.localix.ai/jwks"}"#;

fuzz_target!(|data: &[u8]| {
    let Ok(issuer) = Issuer::try_from("https://platform.localix.ai".to_owned()) else {
        return;
    };
    let settings = Settings {
        issuer,
        wall_ms: 1_795_996_800_000,
        relay: Some("https://platform.localix.ai/relay".to_owned()),
    };
    let mut account = Account::new(settings, Ok(None), Now::from_millis(0));
    let mut out = Vec::new();
    let now = Now::from_millis(1);
    let begin = Input::Begin {
        call: CallId(1),
        how: AuthHow::Browser,
        seed: Seed([7; 32]),
    };
    account.on(now, begin, &mut out);
    let mut attempt = None;
    let mut authorize = None;
    for _ in 0..4 {
        let effects = std::mem::take(&mut out);
        for effect in effects {
            match effect {
                Effect::Http(id, _) => {
                    let body = DISCOVERY.as_bytes().to_vec();
                    let answer = Ok(Response { status: 200, body });
                    account.on(now, Input::Http { id, answer }, &mut out);
                }
                Effect::Listen(id) => {
                    attempt = Some(id.clone());
                    let port = Ok(40_000);
                    account.on(now, Input::Listening { attempt: id, port }, &mut out);
                }
                Effect::Answer(_, localixd_account::Answer::Begun(begun)) => {
                    authorize = Some(begun.url);
                }
                _ => {}
            }
        }
    }
    let (Some(attempt), Some(authorize)) = (attempt, authorize) else {
        panic!("the attempt never waited for its browser");
    };
    let text = String::from_utf8_lossy(data);
    let params: Vec<(String, String)> = text
        .split('&')
        .map(|pair| pair.split_once('=').unwrap_or((pair, "")))
        .map(|(name, value)| (name.to_owned(), value.to_owned()))
        .collect();
    let state = authorize
        .split(['?', '&'])
        .find_map(|pair| pair.strip_prefix("state="))
        .unwrap_or_default()
        .to_owned();
    let matched = params
        .iter()
        .any(|(name, value)| name == "state" && *value == state);
    let page = PageId(9);
    account.on(
        now,
        Input::Callback {
            attempt,
            page,
            params,
        },
        &mut out,
    );
    let pages = out
        .iter()
        .filter(|effect| matches!(effect, Effect::Page(id, _) if *id == page));
    let spent = out.iter().any(|effect| matches!(effect, Effect::Http(..)));
    assert!(
        matched || !spent,
        "a code went to the issuer without the attempt's state"
    );
    // A code spent is answered once the sign-in ends; anything else at once.
    assert_eq!(
        pages.count(),
        usize::from(!spent),
        "the browser is answered once"
    );
});
