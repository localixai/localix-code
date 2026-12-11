//! What an OpenID Connect issuer answers the daemon's sign-in (V5): any bytes as its discovery
//! document, a token endpoint's answer at any status, a device authorization's answer, and the
//! UserInfo endpoint's. Nothing panics, nothing read sends the daemon or the person off the
//! issuer's origin (every endpoint discovered and every address to open is the issuer's,
//! `docs/account.md`), and a profile that does not read is said by its place alone, never by a
//! value in it.

#![no_main]

use libfuzzer_sys::fuzz_target;
use localixd_account::Response;
use localixd_account::oidc::{TokenAnswer, device_start, discovery, refusal, token_answer};
use localixd_account::profile::userinfo;
use localixd_contracts::ext::account::Issuer;

fuzz_target!(|data: &[u8]| {
    let Ok(issuer) = Issuer::try_from("https://platform.localix.ai".to_owned()) else {
        return;
    };
    if let Ok(found) = discovery(data, &issuer) {
        let optional = [
            found.device.as_deref(),
            found.revocation.as_deref(),
            found.userinfo.as_deref(),
        ];
        for endpoint in [found.authorization.as_str(), &found.token, &found.jwks]
            .into_iter()
            .chain(optional.into_iter().flatten())
        {
            assert!(issuer.holds(endpoint), "{endpoint:?} is not the issuer's");
        }
    }
    let status = data
        .first()
        .map_or(200, |first| 200 + u16::from(*first % 4) * 100);
    let response = Response {
        status,
        body: data.to_vec(),
    };
    if let TokenAnswer::Tokens(tokens) = token_answer(&response) {
        assert!(!tokens.access.expose().is_empty());
    }
    drop(refusal(&response));
    if let Err(words) = userinfo(&response) {
        let placed = words.starts_with("the issuer answered ")
            || (words.starts_with("its answer is ") && words.contains(" at line "));
        assert!(placed, "{words:?}");
    }
    if let Ok(started) = device_start(&response, &issuer) {
        assert!(
            issuer.holds(&started.url),
            "{:?} is not the issuer's",
            started.url
        );
        assert!(started.interval > 0);
    }
});
