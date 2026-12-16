//! Unit tests of the authorization address: the client's own parameters, PKCE by S256, and
//! `provider` and `prompt=none` only when asked.

use super::{HttpIssuer, IssuerConfig};
use session_application::AuthorizeAsk;
use session_domain::Provider;
use std::time::Duration;

fn issuer() -> HttpIssuer {
    HttpIssuer::new(IssuerConfig {
        issuer: String::from("https://id.example"),
        client: String::from("code-web"),
        secret: String::from("s"),
        redirect_uri: String::from("https://code.example/auth/callback"),
        deadline: Duration::from_secs(1),
        keys_refetch: Duration::from_secs(30),
    })
    .unwrap()
}

fn ask(provider: Option<Provider>, quiet: bool) -> AuthorizeAsk {
    AuthorizeAsk {
        state: String::from("st"),
        nonce: String::from("no"),
        challenge: String::from("ch"),
        provider,
        quiet,
    }
}

#[test]
fn the_address_carries_the_clients_parameters_and_only_what_was_asked() {
    let plain = issuer()
        .authorize_url("https://id.example/oauth/authorize", &ask(None, false))
        .unwrap();
    assert_eq!(
        plain,
        "https://id.example/oauth/authorize?response_type=code&client_id=code-web&redirect_uri=https%3A%2F%2Fcode.example%2Fauth%2Fcallback&scope=openid+email+profile&state=st&nonce=no&code_challenge=ch&code_challenge_method=S256"
    );
    let quiet = issuer()
        .authorize_url(
            "https://id.example/oauth/authorize",
            &ask(Some(Provider::Google), true),
        )
        .unwrap();
    assert!(quiet.ends_with("&provider=google&prompt=none"), "{quiet}");
}
