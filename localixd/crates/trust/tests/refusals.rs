//! The contract's refusal cases (`docs/trust.md`, "Vectors"): each is refused for its own reason,
//! and a refused entry leaves the log as it was.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

#[path = "support/chains.rs"]
mod chains;

use localixd_trust::{
    Body, Conflict, DeviceRecord, Entry, Hash, KeyId, Log, LogId, Malformed, Refused, Unsigned,
};

/// A log holding A's genesis alone.
fn genesis() -> Log {
    let a = chains::a();
    let mut log = Log::default();
    log.append(Log::genesis(chains::LOG, a.record(&chains::LOG)).sign(&a.key))
        .unwrap();
    log
}

/// Appends `entry` and checks it is refused for `why` with the log unchanged.
fn refused(mut log: Log, entry: Entry, why: Refused) {
    let before = log.clone();
    assert_eq!(log.append(entry), Err(Conflict::Refused(why)));
    assert_eq!(log, before);
}

fn add_b(log: &Log) -> Unsigned {
    let body = Body::AddDevice(chains::b().record(&chains::LOG));
    log.next(chains::a().id(), body).unwrap()
}

#[test]
fn a_bad_signature() {
    let log = genesis();
    let entry = add_b(&log).sign(&chains::b().key);
    refused(log, entry, Refused::Signature);
}

#[test]
fn a_foreign_prev() {
    let log = genesis();
    let mut unsigned = add_b(&log);
    unsigned.prev = Hash::of(b"another history");
    refused(log, unsigned.sign(&chains::a().key), Refused::Prev);
}

#[test]
fn a_skipped_seq() {
    let log = genesis();
    let mut unsigned = add_b(&log);
    unsigned.seq = 3;
    refused(log, unsigned.sign(&chains::a().key), Refused::Seq);
}

#[test]
fn a_second_genesis() {
    let log = genesis();
    let b = chains::b();
    let mut unsigned = Log::genesis(chains::LOG, b.record(&chains::LOG));
    unsigned.seq = 2;
    unsigned.prev = log.head().head;
    refused(log, unsigned.sign(&b.key), Refused::Signer);
    let a = chains::a();
    let mut again = Log::genesis(chains::LOG, a.record(&chains::LOG));
    let log = genesis();
    again.seq = 2;
    again.prev = log.head().head;
    refused(log, again.sign(&a.key), Refused::Seq);
}

#[test]
fn removing_the_last_device() {
    let log = genesis();
    let a = chains::a();
    let entry = log.next(a.id(), Body::Remove(a.id())).unwrap().sign(&a.key);
    refused(log, entry, Refused::LastDevice);
}

#[test]
fn an_enrolment_key_used_twice() {
    let (log, _) = chains::second_chain();
    let key = chains::enroll_key();
    let other = chains::fixed(0x04, 0x14, "ci-2", "linux");
    let body = Body::AddDevice(other.record(&chains::LOG));
    let entry = log.next(KeyId::of(&key.public()), body).unwrap().sign(&key);
    refused(log, entry, Refused::Signer);
}

#[test]
fn an_add_device_with_a_bad_pop() {
    let log = genesis();
    let b = chains::b();
    let record = DeviceRecord {
        noise: [0x99; 32],
        ..b.record(&chains::LOG)
    };
    let entry = log.next(chains::a().id(), Body::AddDevice(record)).unwrap();
    refused(log, entry.sign(&chains::a().key), Refused::Pop);
    let log = genesis();
    let lifted = b.record(&LogId::from_bytes([0x0c; 16]));
    let entry = log.next(chains::a().id(), Body::AddDevice(lifted)).unwrap();
    refused(log, entry.sign(&chains::a().key), Refused::Pop);
}

/// The bytes of a valid entry with one byte changed at `at`, signed again by A.
fn resigned(mut bytes: Vec<u8>) -> Vec<u8> {
    let at = bytes.len() - 64;
    let signature = chains::a().key.sign(&bytes[..at]);
    bytes[at..].copy_from_slice(&signature);
    bytes
}

#[test]
fn an_unknown_kind() {
    let log = genesis();
    let mut bytes = add_b(&log).sign(&chains::a().key).bytes().to_vec();
    // The kind is after the magic (16), the log's id (16), seq (8) and prev (32).
    bytes[72] = 6;
    assert_eq!(Entry::parse(&resigned(bytes)), Err(Malformed::Form));
}

#[test]
fn an_extra_trailing_byte() {
    let log = genesis();
    let mut bytes = add_b(&log).sign(&chains::a().key).bytes().to_vec();
    bytes.push(0);
    assert_eq!(Entry::parse(&bytes), Err(Malformed::Form));
    let mut inside = add_b(&log).bytes();
    // A byte added inside the body's field, its length raised to match.
    let len_at = 16 + 16 + 8 + 32 + 1 + 16;
    let len = u16::from_be_bytes([inside[len_at], inside[len_at + 1]]) + 1;
    inside[len_at..len_at + 2].copy_from_slice(&len.to_be_bytes());
    inside.push(0);
    inside.extend_from_slice(&[0; 64]);
    assert_eq!(Entry::parse(&resigned(inside)), Err(Malformed::Form));
}

#[test]
fn more_than_a_kibibyte() {
    assert_eq!(Entry::parse(&[0; 1025]), Err(Malformed::TooLong));
}

#[test]
fn another_logs_entry() {
    let log = genesis();
    let mut unsigned = add_b(&log);
    unsigned.log = LogId::from_bytes([0x0c; 16]);
    refused(log, unsigned.sign(&chains::a().key), Refused::OtherLog);
}

#[test]
fn an_unknown_signer() {
    let log = genesis();
    let b = chains::b();
    let entry = log
        .next(b.id(), Body::Remove(chains::a().id()))
        .unwrap()
        .sign(&b.key);
    refused(log, entry, Refused::Signer);
}

#[test]
fn sync_refuses_entries_past_said_seq_or_mismatched_log_id() {
    let a = chains::a();
    let e1 = Log::genesis(chains::LOG, a.record(&chains::LOG)).sign(&a.key);
    let mut full = Log::default();
    full.append(e1.clone()).unwrap();
    let e2 = add_b(&full).sign(&a.key);
    let mut log = Log::default();
    // Server claims seq 1 but sends 2 entries: refused as Forked.
    let short_head = localixd_trust::Head {
        log: Some(chains::LOG),
        seq: 1,
        head: e1.hash(),
    };
    assert_eq!(
        log.sync(short_head, vec![e1.clone(), e2]),
        Err(Conflict::Forked)
    );
    assert_eq!(log.seq(), 0);
    // Server claims another log id than the entries it sent: refused as OtherLog.
    let wrong_log = localixd_trust::Head {
        log: Some(LogId::from_bytes([0xee; 16])),
        seq: 1,
        head: e1.hash(),
    };
    assert_eq!(log.sync(wrong_log, vec![e1]), Err(Conflict::OtherLog));
    assert_eq!(log.seq(), 0);
}
