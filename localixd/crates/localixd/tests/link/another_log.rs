//! A relay that shows a new machine a log of its own making in the place of the account's
//! (`docs/trust.md`, "Enrolment keys"): it knows the public half of an enrolment key, since the
//! account's log holds it, and can write it into a log whose devices are its own. The key names the
//! entry that made it, so the machine that joins with it takes no other log, and keeps none. The
//! relay's log may leave the key out instead: the machine then waits to be let into it no more.

use crate::members::{Machine, device_of, enroll_key, stands, state};
use crate::rig::{LINK_WITHIN, Rig};
use localixd_conformance::serve::{self, Acp};
use localixd_conformance::{Failure, Lie, Outcome, ensure};
use localixd_contracts::wire::base64::decode_url;
use localixd_e2e::device::DeviceKey;
use localixd_trust::{
    Body, DeviceRecord, EnrollKey, KeyId, Limit, Log, LogId, Text, enroll_key_text,
};

fn failed(error: impl std::fmt::Display) -> Failure {
    Failure(error.to_string())
}

/// The signing key an enrolment key's text holds: its first 32 bytes.
fn signing(key: &str) -> Result<DeviceKey, Failure> {
    let text = key.strip_prefix("lxe_").unwrap_or_default();
    let bytes = decode_url(text).map_err(failed)?;
    let seed = bytes.first_chunk::<32>();
    seed.map(DeviceKey::from_seed)
        .ok_or_else(|| Failure(format!("not a key: {key}")))
}

/// A log whose one device is `maker`'s, with an entry for each public key of `keys`.
pub(crate) fn another(maker: &DeviceKey, keys: &[&DeviceKey]) -> Result<Log, Failure> {
    let (id, signer) = (LogId::from_bytes([5; 16]), KeyId::of(&maker.public()));
    let name = Text::new("mac", Limit::Name).map_err(failed)?;
    let platform = Text::new("macos", Limit::Platform).map_err(failed)?;
    let record = DeviceRecord::signed(maker, &id, [6; 32], name, platform);
    let mut log = Log::default();
    log.append(Log::genesis(id, record).sign(maker))
        .map_err(failed)?;
    for key in keys {
        let entry = Body::EnrollKey(EnrollKey {
            key: key.public(),
            expires_at: 4_102_444_800,
            label: Text::new("ci", Limit::Label).map_err(failed)?,
        });
        let unsigned = log.next(signer, entry);
        let unsigned = unsigned.ok_or_else(|| Failure("an empty log".to_owned()))?;
        log.append(unsigned.sign(maker)).map_err(failed)?;
    }
    Ok(log)
}

/// From now on the relay shows `log` to every machine but the rig's.
pub(crate) fn shows(rig: &Rig, log: &Log) -> Outcome {
    let entries = log.entries().iter().map(|e| e.bytes().to_vec()).collect();
    rig.relay.show_another(entries, &device_of(rig, &rig.home)?);
    Ok(())
}

/// The machine is in no log, asks to be let into none, and lets no device in.
fn keeps_nothing(rig: &Rig, machine: &Machine) -> Outcome {
    let held = state(rig, &machine.home)?;
    ensure(
        held["standing"] == "conflict"
            && held["joining"].is_null()
            && held["devices"] == serde_json::json!([]),
        || format!("the machine kept another log: {held}"),
    )?;
    let log = machine.home.path().join("trust").join("log.json");
    let log = std::fs::read_to_string(log).unwrap_or_default();
    let log: serde_json::Value = serde_json::from_str(&log).unwrap_or_default();
    ensure(log["devices"] == serde_json::json!([]), || {
        format!("log.json: {log}")
    })
}

/// A key made on the rig's machine lets a new one into the log it was made in alone: shown
/// another log that holds the same public key, the sign-in ends saying so.
pub(crate) fn link_trust_an_enrolment_key_joins_its_own_log_alone(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let key = enroll_key(rig, "ci")?;
    shows(
        rig,
        &another(&DeviceKey::from_seed(&[4; 32]), &[&signing(&key)?])?,
    )?;
    let machine = Machine::started(rig)?;
    let ended = machine.login(rig, &["--enroll-key", &key])?.ended()?;
    ensure(
        ended.code == Some(1) && ended.errors.contains("another trust log"),
        || format!("login --enroll-key on another log: {ended:?}"),
    )?;
    keeps_nothing(rig, &machine)
}

/// A machine already let into the other log is told the same as the key is given to it, and
/// leaves that log.
pub(crate) fn link_trust_an_enrolment_key_takes_a_machine_out_of_another_log(
    rig: &mut Rig,
) -> Outcome {
    rig.linked()?;
    let key = enroll_key(rig, "ci")?;
    let theirs = DeviceKey::from_seed(&[8; 32]);
    let log = another(&DeviceKey::from_seed(&[4; 32]), &[&signing(&key)?, &theirs])?;
    shows(rig, &log)?;
    let machine = Machine::started(rig)?;
    let let_in = enroll_key_text(&theirs, &log.head().head);
    let ended = machine.login(rig, &["--enroll-key", &let_in])?.ended()?;
    ensure(ended.code == Some(0), || {
        format!("login with the other log's own key: {ended:?}")
    })?;
    let joins = machine.run(rig, &["devices", "join", "--enroll-key", &key])?;
    ensure(
        joins.code == Some(1) && joins.stderr.contains("another trust log"),
        || format!("devices join --enroll-key: {joins:?}"),
    )?;
    keeps_nothing(rig, &machine)
}

/// The other log leaves the key out, and the machine asked on its own to be let into it as it
/// signed in: that request ends too, so no device of that log can finish it.
pub(crate) fn link_trust_a_key_left_out_of_another_log_joins_nothing(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let key = enroll_key(rig, "ci")?;
    shows(rig, &another(&DeviceKey::from_seed(&[4; 32]), &[])?)?;
    let machine = Machine::started(rig)?;
    let ended = machine.login(rig, &["--enroll-key", &key])?.ended()?;
    ensure(
        ended.code == Some(1) && ended.errors.contains("another trust log"),
        || format!("login --enroll-key on a log without the key: {ended:?}"),
    )?;
    keeps_nothing(rig, &machine)
}

/// A device of a log that never held the key is told it may be in another log than the key's, and
/// how to start over; its log stays, since the key may be the wrong one.
pub(crate) fn link_trust_a_device_given_a_key_of_another_log_is_told(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let key = enroll_key(rig, "ci")?;
    let theirs = DeviceKey::from_seed(&[8; 32]);
    let log = another(&DeviceKey::from_seed(&[4; 32]), &[&theirs])?;
    shows(rig, &log)?;
    let machine = Machine::started(rig)?;
    let let_in = enroll_key_text(&theirs, &log.head().head);
    let ended = machine.login(rig, &["--enroll-key", &let_in])?.ended()?;
    ensure(ended.code == Some(0), || {
        format!("login with the other log's own key: {ended:?}")
    })?;
    let joins = machine.run(rig, &["devices", "join", "--enroll-key", &key])?;
    ensure(
        joins.code == Some(1)
            && joins.stderr.contains("another log")
            && joins.stderr.contains("devices trust-reset"),
        || format!("devices join --enroll-key: {joins:?}"),
    )?;
    stands(rig, &machine.home, "member").map(drop)
}

/// The relay gives no log as the key is given, so none can be checked against it: that is said,
/// the request the machine made on its own ends, and it makes no other as the relay shows a log.
pub(crate) fn link_trust_a_key_with_the_log_unread_leaves_no_request(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let key = enroll_key(rig, "ci")?;
    shows(rig, &another(&DeviceKey::from_seed(&[4; 32]), &[])?)?;
    let mut machine = Machine::started(rig)?;
    let _login = machine.login(rig, &[])?;
    stands(rig, &machine.home, "joining")?;
    rig.relay.lie(Some(Lie::Refused));
    let joins = machine.run(rig, &["devices", "join", "--enroll-key", &key])?;
    ensure(
        joins.code == Some(1) && joins.stderr.contains("503"),
        || format!("devices join --enroll-key with no log given: {joins:?}"),
    )?;
    asks_nothing(rig, &mut machine)
}

/// The same of a machine that signs in with the key: the first read of the log is the one refused.
pub(crate) fn link_trust_a_sign_in_with_a_key_asks_nothing_on_its_own(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let key = enroll_key(rig, "ci")?;
    rig.relay.lie(Some(Lie::Refused));
    let mut machine = Machine::started(rig)?;
    let ended = machine.login(rig, &["--enroll-key", &key])?.ended()?;
    ensure(
        ended.code == Some(1) && ended.errors.contains("503"),
        || format!("login --enroll-key with no log given: {ended:?}"),
    )?;
    asks_nothing(rig, &mut machine)
}

/// Shown a log of another making, which grows, the machine reads it and asks by itself to be let
/// in neither then nor started again; a person who asks with no key has it ask.
pub(crate) fn asks_nothing(rig: &Rig, machine: &mut Machine) -> Outcome {
    let maker = DeviceKey::from_seed(&[4; 32]);
    let keys = [[1; 32], [2; 32]].map(|seed| DeviceKey::from_seed(&seed));
    for (grown, keys) in [&[][..], &[&keys[0]], &[&keys[0], &keys[1]]]
        .iter()
        .enumerate()
    {
        if grown == 2 {
            machine.restarted(rig)?;
        }
        // The log grows with the link up, so the machine reads it as the link says so: the
        // moment it asks on its own, before it answers for its state.
        rig.relay.wait_open(2, LINK_WITHIN)?;
        shows(rig, &another(&maker, keys)?)?;
        let mut held = serde_json::Value::Null;
        let read = serve::eventually(LINK_WITHIN, || {
            held = state(rig, &machine.home).unwrap_or_default();
            held["seq"] == grown + 1
        });
        ensure(
            read && held["standing"] == "outside" && held["joining"].is_null(),
            || format!("after {} entries: {held}", grown + 1),
        )?;
    }
    let mut asks = Acp::start(rig.binary(), &machine.home, &["acp"])?;
    let asked = asks.request("_ai.localix/trust/join", &serde_json::json!({}))?;
    ensure(asked["result"]["standing"] == "joining", || {
        format!("trust/join: {asked}")
    })
}
