//! An enrolment key known before the sign-in it came with takes effect (`docs/trust.md`,
//! "Enrolment keys"): `login` with a key it can hand to no `serve`, or one that is no key, signs
//! nothing in; `serve` knows of a key as the sign-in begins, so a `login` cut short leaves no
//! machine asking the relay's own log to let it in; and a `login` with no key is the person asking
//! without one, whatever came of a key before it.

use crate::another_log::{another, asks_nothing, shows};
use crate::members::{Machine, enroll_key, keyed};
use crate::rig::{Rig, ran_ok};
use localixd_conformance::serve::{self, Admission, Linked, Login, Serve};
use localixd_conformance::{Home, Lie, Outcome, ensure};
use localixd_e2e::device::DeviceKey;

/// `login --code --enroll-key <key>` in `home` ended refused, for `reason`, before it showed a
/// code to sign in with, and the machine is signed in to nothing.
fn signs_nothing_in(rig: &Rig, home: &Home, key: &str, reason: &str) -> Outcome {
    let args = ["login", "--code", "--enroll-key", key];
    let login = serve::run(rig.binary(), home, &args)?;
    ensure(
        login.code == Some(1) && login.stdout.is_empty() && login.stderr.contains(reason),
        || format!("login --enroll-key: {login:?}"),
    )?;
    let account = serve::run(rig.binary(), home, &["account"])?;
    ensure(account.stdout.starts_with("Not signed in"), || {
        format!("account: {account:?}")
    })
}

/// `login` with no key says this machine asks to join.
fn asks_to_join(rig: &Rig, machine: &Machine) -> Outcome {
    let mut login = machine.login(rig, &[])?;
    let asks = login.next(|line| line.starts_with("This machine asks to join").then_some(()));
    ensure(asks.is_some(), || {
        format!("no request: {:?}", login.heard())
    })
}

/// `login --enroll-key <key>` on `machine`, killed as it shows its code, on a relay that shows a
/// log of another making without the key.
fn cut_on_another_log(rig: &Rig, mut machine: Machine, key: &str) -> Outcome {
    shows(rig, &another(&DeviceKey::from_seed(&[4; 32]), &[])?)?;
    let args = ["--enroll-key", key];
    Login::cut(rig.binary(), &machine.home, &rig.issuer, &args)?;
    asks_nothing(rig, &mut machine)
}

/// With no `serve` to take the key, the sign-in does not begin, and what to run is said.
pub(crate) fn link_trust_a_key_with_no_serve_signs_nothing_in(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let key = enroll_key(rig, "ci")?;
    let home = Home::new();
    let linked = Linked::by(Admission::Log);
    serve::write_relay(&home, rig.issuer.url(), &rig.relay.url(), &linked)?;
    signs_nothing_in(rig, &home, &key, "localixd serve --detach")
}

/// A text that is no key is refused as the first thing, and marks nothing: the next `login`, with
/// no key, asks to join.
pub(crate) fn link_trust_a_mistyped_key_signs_nothing_in(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let machine = Machine::started(rig)?;
    signs_nothing_in(rig, &machine.home, "lxe_typo", "not an enrolment key")?;
    asks_to_join(rig, &machine)
}

/// `serve` finished the sign-in of a `login` killed before the machine joined: it knows of the
/// key, and asks no log of the relay's to let it in.
pub(crate) fn link_trust_a_key_is_known_though_its_login_was_cut(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let key = enroll_key(rig, "ci")?;
    let machine = Machine::started(rig)?;
    cut_on_another_log(rig, machine, &key)
}

/// The same of a machine in the log of the account it was signed in to before, whose own entry
/// there says nothing of the account it signs in to now.
pub(crate) fn link_trust_a_key_for_another_account_is_known_too(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let machine = keyed(rig)?;
    let key = enroll_key(rig, "ci")?;
    ran_ok(&machine.run(rig, &["logout"])?, "logout")?;
    rig.issuer.with(|issuer| issuer.sign_in_as("another"));
    cut_on_another_log(rig, machine, &key)
}

/// A key that could not be used leaves the machine asking nothing; signed out and in again with
/// no key, it asks, as the person did.
pub(crate) fn link_trust_a_plain_login_asks_after_a_key_that_failed(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let key = enroll_key(rig, "ci")?;
    rig.relay.lie(Some(Lie::Refused));
    let machine = Machine::started(rig)?;
    let ended = machine.login(rig, &["--enroll-key", &key])?.ended()?;
    ensure(
        ended.code == Some(1) && ended.errors.contains("503"),
        || format!("login --enroll-key with no log given: {ended:?}"),
    )?;
    rig.relay.lie(None);
    ran_ok(&machine.run(rig, &["logout"])?, "logout")?;
    asks_to_join(rig, &machine)
}

/// By account a key is of no use, and `login` signs in with one as without, whether or not a
/// `serve` runs.
pub(crate) fn link_by_account_a_key_changes_nothing(rig: &mut Rig) -> Outcome {
    for runs in [false, true] {
        let home = Home::new();
        let linked = Linked::by(Admission::Account);
        serve::write_relay(&home, rig.issuer.url(), &rig.relay.url(), &linked)?;
        let _serve = runs
            .then(|| Serve::start(rig.binary(), &home))
            .transpose()?;
        let given: (&[&str], &[(&str, &str)]) = (&["--enroll-key", "lxe_unused"], &[]);
        let ended = Login::start(rig.binary(), &home, &rig.issuer, given)?.ended()?;
        ensure(ended.code == Some(0), || {
            format!("login, serve running: {runs}: {ended:?}")
        })?;
    }
    Ok(())
}
