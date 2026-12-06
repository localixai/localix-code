//! The daemon's login against opaque-ke's own client (V1): a registration and a login round trip,
//! a wrong password refused, every malformed message refused without a reason, both ends'
//! channels opening each other's frames, and the password file read back as it was written.
//! Every stretch is argon2id at 64 MiB, so the properties that stretch run few cases; the ones
//! over the channel and the parsers run many.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

#[path = "support/client.rs"]
mod client;

use std::sync::LazyLock;

use localixd_e2e::FrameOptions;
use localixd_login::{Password, PasswordFile, Random, Refused, Side, channel};
use proptest::prelude::*;

const PASSWORD: &str = "correct horse battery";

/// One file for the tests that need any: each new one costs a stretch.
static FILE: LazyLock<PasswordFile> = LazyLock::new(|| {
    let password = Password::new(PASSWORD.to_owned()).unwrap();
    PasswordFile::create(&password, &mut Random::from_seed([1; 32])).unwrap()
});

#[test]
fn a_login_with_the_password_keys_one_channel_on_both_ends() {
    let started = client::start(PASSWORD, &mut Random::from_seed([2; 32]));
    let answered = FILE
        .answer(&started.first, &mut Random::from_seed([3; 32]))
        .unwrap();
    let reply = answered.reply().to_vec();
    let (last, mut on_client) =
        client::finish(started, PASSWORD, &reply, &mut Random::from_seed([4; 32])).unwrap();
    let mut on_daemon = answered
        .finish(&last)
        .unwrap()
        .channel(FrameOptions::default());
    let sealed = on_client.seal(b"{\"jsonrpc\":\"2.0\"}").unwrap();
    assert_eq!(&*on_daemon.open(sealed).unwrap(), b"{\"jsonrpc\":\"2.0\"}");
    let sealed = on_daemon.seal(b"answer").unwrap();
    assert_eq!(&*on_client.open(sealed).unwrap(), b"answer");
    // A frame reflected back to the end that sealed it does not open there: the directions'
    // keys differ.
    let own = on_daemon.seal(b"again").unwrap();
    assert!(on_daemon.open(own).is_err());
}

#[test]
fn a_wrong_password_is_refused_by_the_client_and_by_the_daemon() {
    let started = client::start("wrong horse battery", &mut Random::from_seed([5; 32]));
    let answered = FILE
        .answer(&started.first, &mut Random::from_seed([6; 32]))
        .unwrap();
    let reply = answered.reply().to_vec();
    // The client finds it first: the envelope does not open under a wrong password.
    assert!(
        client::finish(
            started,
            "wrong horse battery",
            &reply,
            &mut Random::from_seed([7; 32])
        )
        .is_none()
    );
    // A client that goes on anyway, with a KE3 of another login, is refused alike.
    let other = client::start(PASSWORD, &mut Random::from_seed([8; 32]));
    let other_answered = FILE
        .answer(&other.first, &mut Random::from_seed([9; 32]))
        .unwrap();
    let other_reply = other_answered.reply().to_vec();
    let (other_last, _) = client::finish(
        other,
        PASSWORD,
        &other_reply,
        &mut Random::from_seed([10; 32]),
    )
    .unwrap();
    assert_eq!(answered.finish(&other_last).unwrap_err(), Refused);
}

#[test]
fn a_daemon_with_another_password_looks_as_a_wrong_password_does() {
    let password = Password::new("another password".to_owned()).unwrap();
    let other = PasswordFile::create(&password, &mut Random::from_seed([11; 32])).unwrap();
    let started = client::start(PASSWORD, &mut Random::from_seed([12; 32]));
    let answered = other
        .answer(&started.first, &mut Random::from_seed([13; 32]))
        .unwrap();
    let reply = answered.reply().to_vec();
    assert_eq!(
        reply.len(),
        FILE.answer(&started.first, &mut Random::from_seed([13; 32]))
            .unwrap()
            .reply()
            .len()
    );
    assert!(client::finish(started, PASSWORD, &reply, &mut Random::from_seed([14; 32])).is_none());
    assert_ne!(FILE.server_key(), other.server_key());
}

#[test]
fn the_file_reads_back_as_it_was_written_and_holds_no_password() {
    let bytes = FILE.to_bytes();
    let read = PasswordFile::from_bytes(&bytes).unwrap();
    assert_eq!(*read.to_bytes(), *bytes);
    assert_eq!(read.server_key(), FILE.server_key());
    assert!(
        !bytes
            .windows(PASSWORD.len())
            .any(|window| window == PASSWORD.as_bytes())
    );
    // A login against the file read back works as against the one made.
    let started = client::start(PASSWORD, &mut Random::from_seed([15; 32]));
    let answered = read
        .answer(&started.first, &mut Random::from_seed([16; 32]))
        .unwrap();
    let reply = answered.reply().to_vec();
    let (last, _) =
        client::finish(started, PASSWORD, &reply, &mut Random::from_seed([17; 32])).unwrap();
    assert!(answered.finish(&last).is_ok());
}

#[test]
fn a_seeded_login_repeats_byte_for_byte() {
    let first = client::start(PASSWORD, &mut Random::from_seed([18; 32])).first;
    let again = client::start(PASSWORD, &mut Random::from_seed([18; 32])).first;
    assert_eq!(first, again);
    let a = FILE
        .answer(&first, &mut Random::from_seed([19; 32]))
        .unwrap();
    let b = FILE
        .answer(&first, &mut Random::from_seed([19; 32]))
        .unwrap();
    assert_eq!(a.reply(), b.reply());
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 256, ..ProptestConfig::default() })]

    /// Any bytes as a first or last message are an answer or a refusal, never a panic, and a
    /// refusal is the one reasonless value.
    #[test]
    fn any_message_is_answered_or_refused(first in proptest::collection::vec(any::<u8>(), 0..200),
                                          last in proptest::collection::vec(any::<u8>(), 0..100)) {
        if let Ok(answered) = FILE.answer(&first, &mut Random::from_seed([20; 32])) {
            prop_assert_eq!(answered.finish(&last).unwrap_err(), Refused);
        }
    }

    /// Any bytes are a password file or not one; a file cut short or lengthened is not one.
    #[test]
    fn a_damaged_file_is_not_a_file(cut in 0_usize..400, tail in proptest::collection::vec(any::<u8>(), 1..8)) {
        let bytes = FILE.to_bytes();
        let cut = cut.min(bytes.len() - 1);
        prop_assert!(PasswordFile::from_bytes(&bytes[..cut]).is_err());
        let mut longer = bytes.to_vec();
        longer.extend_from_slice(&tail);
        prop_assert!(PasswordFile::from_bytes(&longer).is_err());
    }

    /// Both ends of one session key and transcript open each other's frames, in order, both
    /// ways; one changed byte of the transcript and nothing opens.
    #[test]
    fn the_two_ends_agree_only_on_one_transcript(
        key in proptest::collection::vec(any::<u8>(), 64),
        ke1 in proptest::collection::vec(any::<u8>(), 96),
        ke2 in proptest::collection::vec(any::<u8>(), 320),
        ke3 in proptest::collection::vec(any::<u8>(), 64),
        bodies in proptest::collection::vec(proptest::collection::vec(any::<u8>(), 0..64), 1..6),
        flip in 0_usize..480,
    ) {
        let options = FrameOptions::default();
        let mut client = channel(&key, [&ke1, &ke2, &ke3], Side::Client, options);
        let mut daemon = channel(&key, [&ke1, &ke2, &ke3], Side::Daemon, options);
        for body in &bodies {
            let sealed = client.seal(body).unwrap();
            prop_assert_eq!(&*daemon.open(sealed).unwrap(), &body[..]);
            let sealed = daemon.seal(body).unwrap();
            prop_assert_eq!(&*client.open(sealed).unwrap(), &body[..]);
        }
        let mut whole = [&ke1[..], &ke2, &ke3].concat();
        whole[flip] ^= 1;
        let (one, rest) = whole.split_at(96);
        let (two, three) = rest.split_at(320);
        let mut other = channel(&key, [one, two, three], Side::Daemon, options);
        let sealed = channel(&key, [&ke1, &ke2, &ke3], Side::Client, options).seal(b"x").unwrap();
        prop_assert!(other.open(sealed).is_err());
    }
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 3, ..ProptestConfig::default() })]

    /// Any password logs in with itself and is refused with any other (each case is three
    /// stretches).
    #[test]
    fn a_password_opens_only_its_own_file(
        password in "[a-zA-Z0-9 ]{8,24}",
        other in "[a-zA-Z0-9 ]{8,24}",
        seed in any::<[u8; 32]>(),
    ) {
        prop_assume!(password != other);
        let file = PasswordFile::create(
            &Password::new(password.clone()).unwrap(),
            &mut Random::from_seed(seed),
        ).unwrap();
        let mut random = Random::from_seed(seed);
        let right = client::start(&password, &mut random);
        let answered = file.answer(&right.first, &mut random).unwrap();
        let reply = answered.reply().to_vec();
        let (last, _) = client::finish(right, &password, &reply, &mut random).unwrap();
        prop_assert!(answered.finish(&last).is_ok());
        let wrong = client::start(&other, &mut random);
        let answered = file.answer(&wrong.first, &mut random).unwrap();
        let reply = answered.reply().to_vec();
        prop_assert!(client::finish(wrong, &other, &reply, &mut random).is_none());
    }
}
