//! The daemon's proof of its key (DPoP, RFC 9449) held to the fake issuer, which checks it as the
//! Localix Account server does: a sign-in by either way proves one key on every grant request and
//! at UserInfo, and the key kept in `account.json` keeps the grant after a restart; a proof that
//! breaks any one rule ends the attempt at once on `invalid_dpop_proof`, never a wait.

use std::time::Duration;

use localixd_account::Answer;
use localixd_conformance::issuer::Break;
use localixd_contracts::ext::account::{AuthEndedWhy, AuthHow, AuthState};
use localixd_contracts::wire::Open;

use super::state;
use super::world::World;

/// Every rule a proof is held to before any grant is looked at.
const RULES: [Break; 8] = [
    Break::Typ,
    Break::Alg,
    Break::PrivateKey,
    Break::Signature,
    Break::Method,
    Break::Uri,
    Break::Clock,
    Break::Replay,
];

#[test]
fn each_way_in_proves_its_key_and_the_kept_key_keeps_the_grant() {
    for how in [AuthHow::Browser, AuthHow::Code] {
        let mut world = World::new(Ok(None));
        let call = world.begin(how);
        world.pump();
        if how == AuthHow::Code {
            let Some(Answer::Begun(begun)) = world.last(call).cloned() else {
                panic!("{:?}", world.answers)
            };
            world.issuer.approve(&begun.user_code.unwrap());
            world.wait(Duration::from_secs(5));
        } else {
            world.browser(1).unwrap();
            world.pump();
        }
        assert_eq!(state(&world), AuthState::SignedIn, "{how:?}");
        assert_eq!(
            world.account.snapshot().problem,
            None,
            "UserInfo took the bound token"
        );
        let kept = world.saved.clone().unwrap().unwrap();
        assert!(
            kept.grant().is_some(),
            "the key is kept with the refresh token"
        );
        // A restart: the kept key proves the refresh token bound to it.
        let issuer = world.issuer;
        let mut world = World::new(Ok(Some(kept)));
        world.issuer = issuer;
        world.wait(Duration::ZERO);
        assert_eq!(
            state(&world),
            AuthState::SignedIn,
            "{how:?} after a restart"
        );
        assert!(world.account.access_token().is_some());
    }
}

#[test]
fn a_proof_that_breaks_any_rule_ends_the_attempt_at_once() {
    for rule in RULES {
        let mut world = World::new(Ok(None));
        world.issuer.break_proofs(Some(rule));
        world.begin(AuthHow::Code);
        world.pump();
        let snapshot = world.account.snapshot();
        let ended = snapshot
            .ended
            .clone()
            .unwrap_or_else(|| panic!("{rule:?}: {snapshot:?}"));
        assert_eq!(ended.why, Open::Known(AuthEndedWhy::Failed), "{rule:?}");
        let words = ended.message.unwrap_or_default();
        assert!(words.contains("invalid_dpop_proof"), "{rule:?}: {words}");
        assert_eq!(state(&world), AuthState::SignedOut, "{rule:?}");
        assert_eq!(
            world.account.next_due(),
            None,
            "{rule:?}: nothing left to wait for"
        );
    }
}

#[test]
fn a_grant_bound_to_another_key_is_refused_and_the_attempt_ends() {
    let mut world = World::new(Ok(None));
    let call = world.begin(AuthHow::Code);
    world.pump();
    let Some(Answer::Begun(begun)) = world.last(call).cloned() else {
        panic!("{:?}", world.answers)
    };
    world.issuer.break_proofs(Some(Break::OtherKey));
    world.issuer.approve(&begun.user_code.unwrap());
    world.wait(Duration::from_secs(5));
    let ended = world.account.snapshot().ended.unwrap();
    assert_eq!(ended.why, Open::Known(AuthEndedWhy::Failed));
    assert!(ended.message.unwrap_or_default().contains("invalid_grant"));
}

#[test]
fn a_userinfo_proof_without_the_tokens_hash_leaves_the_profile_unread() {
    let mut world = World::new(Ok(None));
    world.issuer.break_proofs(Some(Break::TokenHash));
    world.begin(AuthHow::Browser);
    world.pump();
    world.browser(1).unwrap();
    world.pump();
    let problem = world.account.snapshot().problem;
    assert!(
        problem.is_some(),
        "the profile could not be read: {problem:?}"
    );
}
