//! Unit tests of a sign-in's ask and outcome: a return path is a path of the origin or `/`, an
//! issuer's error code passes only when plain, and the outcome joins the path's query.

use super::{Outcome, Provider, ReturnPath, SignInAsk};

#[test]
fn a_return_path_is_a_path_of_this_origin_or_the_root() {
    let kept = ["/", "/machines?x=1", "/a/b#c"];
    for p in kept {
        assert_eq!(ReturnPath::parse(Some(p)).as_str(), p);
    }
    let long = alloc::format!("/{}", "a".repeat(2048));
    let refused = [
        "",
        "//evil.example",
        "/\\evil.example",
        "https://evil.example/",
        "a/b",
        "/a b",
        "/a\nb",
        long.as_str(),
    ];
    for p in refused {
        assert_eq!(ReturnPath::parse(Some(p)).as_str(), "/", "{p:?}");
    }
    assert_eq!(ReturnPath::parse(None).as_str(), "/");
}

#[test]
fn an_outcome_joins_the_query_before_the_fragment() {
    let failed = Outcome::Failed;
    assert_eq!(
        ReturnPath::parse(Some("/m")).with_outcome(&failed),
        "/m?signin=failed"
    );
    assert_eq!(
        ReturnPath::parse(Some("/m?a=1#f")).with_outcome(&Outcome::Forged),
        "/m?a=1&signin=forged#f"
    );
}

#[test]
fn the_issuers_code_passes_only_when_plain() {
    assert_eq!(Outcome::issuer("login_required").code(), "login_required");
    for raw in ["", "Login", "a-b", "x".repeat(65).as_str(), "<script>"] {
        assert_eq!(Outcome::issuer(raw).code(), "error", "{raw:?}");
    }
}

#[test]
fn the_ask_reads_its_three_parameters() {
    let ask = SignInAsk::read(Some("google"), Some("1"), Some("/x"));
    assert_eq!(
        (ask.provider, ask.quiet, ask.back.as_str()),
        (Some(Provider::Google), true, "/x")
    );
    let plain = SignInAsk::read(Some("facebook"), Some("yes"), None);
    assert_eq!(
        (plain.provider, plain.quiet, plain.back.as_str()),
        (None, false, "/")
    );
}
