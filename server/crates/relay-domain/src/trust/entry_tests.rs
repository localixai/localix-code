//! Unit tests of an entry's bytes: every kind reads back as written, every way of being malformed
//! is named, and any bytes at all read without a panic (the parser's fuzz).

use super::{Body, ENTRY_MOST, EnrollKey, Entry, KeyId, Unsigned};
use crate::Crypto as _;
use crate::trust::tests::{Real, chain_one, chain_two, device_b, enroll_key, id, text};
use crate::trust::{LogField, LogRefusal};
use alloc::vec::Vec;
use proptest::prelude::*;

#[test]
fn every_kind_reads_back_as_written() {
    for entry in chain_one().into_iter().chain(chain_two()) {
        let read = Entry::parse(entry.bytes()).unwrap();
        assert_eq!(read, entry);
        assert_eq!(read.unsigned().bytes(), read.signed_part());
    }
}

#[test]
fn a_key_id_is_the_first_sixteen_bytes_of_the_keys_hash_and_a_device_id() {
    let key = crate::trust::tests::public(0x01);
    let id = KeyId::of_key(&Real, &key);
    assert_eq!(id.bytes()[..], Real.sha256(&key)[..16]);
    assert_eq!(KeyId::of_device(&id.device()), id);
    assert_eq!(id.device().as_str(), "34750f98bd59fcfc946da45aaabe933b");
}

/// An entry's bytes with `edit` made to them.
fn edited(edit: impl FnOnce(&mut Vec<u8>)) -> Vec<u8> {
    let mut bytes = chain_one()[1].bytes().to_vec();
    edit(&mut bytes);
    bytes
}

#[test]
fn each_malformation_is_named() {
    let cases: [(Vec<u8>, LogRefusal); 7] = [
        (edited(|b| b.resize(ENTRY_MOST + 1, 0)), LogRefusal::TooLong),
        (edited(|b| b[0] = b'L'), LogRefusal::Malformed),
        (edited(|b| b.truncate(100)), LogRefusal::Malformed),
        (Vec::from([0u8; 63]), LogRefusal::Malformed),
        (edited(|b| b.push(0)), LogRefusal::TrailingBytes),
        (edited(|b| b[72] = 9), LogRefusal::UnknownKind),
        (edited(|b| b[72] = 3), LogRefusal::TrailingBytes),
    ];
    for (bytes, refusal) in cases {
        assert_eq!(Entry::parse(&bytes), Err(refusal));
    }
}

/// An entry of kind 4 whose body is exactly `body`.
fn rename_with_body(body: &[u8]) -> Vec<u8> {
    let mut bytes = chain_one()[2].signed_part()[..89].to_vec();
    bytes.extend_from_slice(&u16::try_from(body.len()).unwrap().to_be_bytes());
    bytes.extend_from_slice(body);
    bytes.extend_from_slice(&[0; 64]);
    bytes
}

#[test]
fn a_text_that_breaks_its_rules_is_bad_text() {
    let named = |name: &[u8]| {
        let mut body = id(0x02).bytes().to_vec();
        body.extend_from_slice(&u16::try_from(name.len()).unwrap().to_be_bytes());
        body.extend_from_slice(name);
        rename_with_body(&body)
    };
    assert!(Entry::parse(&named(b"box")).is_ok());
    for name in [&b""[..], b" box", b"box\n", &[0xff, 0xfe], &[b'a'; 65]] {
        assert_eq!(
            Entry::parse(&named(name)),
            Err(LogRefusal::BadText),
            "{name:?}"
        );
    }
    assert_eq!(
        Entry::parse(&rename_with_body(&[1; 10])),
        Err(LogRefusal::Malformed)
    );
}

#[test]
fn an_enroll_key_and_a_platform_read_strictly() {
    let unsigned = Unsigned {
        log_id: [1; 16],
        seq: 2,
        prev: [2; 32],
        signer: id(0x01),
        body: Body::EnrollKey(EnrollKey {
            expires_at: u64::MAX,
            ..enroll_key()
        }),
    };
    let entry = unsigned.clone().signed([7; 64]);
    assert_eq!(Entry::parse(entry.bytes()), Ok(entry));
    let mut b = device_b();
    b.platform = text(LogField::Platform, "linux");
    let bytes = Unsigned {
        body: Body::AddDevice(b),
        ..unsigned
    }
    .signed([0; 64])
    .bytes()
    .to_vec();
    let at = bytes.windows(5).position(|w| w == b"linux").unwrap();
    let mut other = bytes;
    other[at..at + 5].copy_from_slice(b"Linux");
    assert_eq!(Entry::parse(&other), Err(LogRefusal::BadText));
}

/// Any entry of any kind, signed with any bytes.
fn any_entry() -> impl Strategy<Value = Entry> {
    let text = "[a-z][a-z0-9 ]{0,30}[a-z]";
    let body = prop_oneof![
        Just(Body::Genesis(device_b())),
        Just(Body::AddDevice(device_b())),
        any::<[u8; 16]>().prop_map(|id| Body::Remove(KeyId::new(id))),
        (any::<[u8; 16]>(), text).prop_map(|(id, name)| {
            Body::Rename(
                KeyId::new(id),
                crate::LogText::new(LogField::Name, &name).unwrap(),
            )
        }),
        (any::<[u8; 32]>(), any::<u64>()).prop_map(|(key_pub, expires_at)| {
            Body::EnrollKey(EnrollKey {
                key_pub,
                expires_at,
                ..enroll_key()
            })
        }),
    ];
    (
        any::<[u8; 16]>(),
        any::<u64>(),
        any::<[u8; 32]>(),
        any::<[u8; 16]>(),
        body,
        any::<[u8; 32]>(),
    )
        .prop_map(|(log_id, seq, prev, signer, body, half)| {
            let unsigned = Unsigned {
                log_id,
                seq,
                prev,
                signer: KeyId::new(signer),
                body,
            };
            unsigned.signed([half, half].concat().try_into().unwrap())
        })
}

proptest! {
    #[test]
    fn what_is_written_reads_back_the_same(entry in any_entry()) {
        prop_assert_eq!(Entry::parse(entry.bytes()), Ok(entry));
    }

    #[test]
    fn any_bytes_read_without_a_panic(bytes in proptest::collection::vec(any::<u8>(), 0..1100)) {
        if let Ok(entry) = Entry::parse(&bytes) {
            prop_assert_eq!(entry.bytes(), &bytes[..]);
        }
    }

    #[test]
    fn a_written_entry_cut_or_grown_never_reads_as_another(entry in any_entry(), cut in 1usize..40) {
        let bytes = entry.bytes();
        let shorter = &bytes[..bytes.len() - cut];
        if let Ok(read) = Entry::parse(shorter) {
            prop_assert_eq!(read.bytes(), shorter);
        }
        let mut longer = bytes.to_vec();
        longer.push(0);
        prop_assert!(Entry::parse(&longer).is_err());
    }
}
