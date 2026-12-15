//! The contract's vectors (`fixtures/vectors.json`, `docs/trust.md` "Vectors"), V4: every entry
//! of both chains byte for byte with its hash, and the short code's commitment, transcript, code,
//! approver's signature and proof for the fixed keys. They were checked against an independent
//! implementation (Node's crypto) when recorded; here the crate must keep producing them, and the
//! public document must keep listing them.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

#[path = "support/chains.rs"]
mod chains;

use localixd_contracts::time::Now;
use localixd_e2e::{KeyPair, PublicKey};
use localixd_trust::enroll::{Approver, Newcomer, Out};
use localixd_trust::frames::Frame;
use localixd_trust::sas::{Code, Transcript, acc_message, commit, pop_message};
use localixd_trust::{Entry, hex};
use serde_json::Value;

fn fixture() -> Value {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/vectors.json");
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key]
        .as_str()
        .unwrap_or_else(|| panic!("{key} missing"))
}

#[test]
fn both_chains_are_the_recorded_bytes() {
    let fixture = fixture();
    let recorded = fixture["entries"].as_array().unwrap();
    let (_, first) = chains::first_chain();
    let (_, second) = chains::second_chain();
    let built: Vec<&Entry> = first.iter().chain(second.iter().skip(1)).collect();
    assert_eq!(built.len(), recorded.len());
    for (entry, vector) in built.into_iter().zip(recorded) {
        let name = text(vector, "name");
        assert_eq!(hex(entry.signed_part()), text(vector, "U"), "{name}: U");
        assert_eq!(hex(entry.bytes()), text(vector, "E"), "{name}: E");
        assert_eq!(
            entry.hash().to_string(),
            text(vector, "hash"),
            "{name}: hash"
        );
        let read = Entry::parse(entry.bytes()).unwrap();
        assert_eq!(&read, entry, "{name}: parse then write");
    }
}

#[test]
fn the_chains_end_where_the_contract_says() {
    let (first, _) = chains::first_chain();
    let state = first.state().unwrap();
    assert_eq!(state.seq(), 4);
    assert_eq!(state.devices().len(), 1);
    assert!(state.removed().contains(&chains::b().id()));
    let (second, _) = chains::second_chain();
    let state = second.state().unwrap();
    let b = &state.devices()[&chains::b().id()];
    let key = localixd_trust::KeyId::of(&chains::enroll_key().public());
    assert_eq!(b.added_by, key);
    assert_eq!(state.enrolments()[&key].consumed_by, Some(chains::b().id()));
}

#[test]
fn the_short_code_is_the_recorded_one() {
    let fixture = fixture();
    let sas = &fixture["sas"];
    let (a, b) = (chains::a(), chains::b());
    let rid = [0x0b; 16];
    let (en, ea) = (
        KeyPair::from_secret(&[0x21; 32]),
        KeyPair::from_secret(&[0x22; 32]),
    );
    let (newcomer_eph, approver_eph) = (*en.public().as_bytes(), *ea.public().as_bytes());
    assert_eq!(hex(&newcomer_eph), text(sas, "eN"));
    assert_eq!(hex(&approver_eph), text(sas, "eA"));
    let commitment = commit(&rid, &b.key.public(), &newcomer_eph);
    assert_eq!(hex(&commitment), text(sas, "commit"));
    let t = Transcript {
        rid: &rid,
        sign: &b.key.public(),
        noise: &b.noise,
        approver: &a.key.public(),
        commit: &commitment,
        newcomer_ephemeral: &newcomer_eph,
        approver_ephemeral: &approver_eph,
        name: &b.name,
        platform: &b.platform,
    }
    .hash();
    assert_eq!(hex(&t), text(sas, "T"));
    let shared = en.agree(&PublicKey::from_bytes(approver_eph)).unwrap();
    let code = Code::derive(&shared, &t);
    assert_eq!(code.to_string().replace(' ', ""), text(sas, "code"));
    let sig = a.key.sign(&acc_message(&rid, &commitment, &approver_eph));
    assert_eq!(hex(&sig), text(sas, "accSig"));
    assert_eq!(hex(&b.key.sign(&pop_message(&t))), text(sas, "pop"));
}

/// Both machines, given the vectors' randomness, show the recorded code and add B.
#[test]
fn both_machines_reach_the_recorded_code() {
    let fixture = fixture();
    let (a, b) = (chains::a(), chains::b());
    let now = Now::from_millis(1_000);
    let device = (&b.noise, b.name.clone(), b.platform.clone());
    let ephemeral = KeyPair::from_secret(&[0x21; 32]);
    let (mut newcomer, ask) =
        Newcomer::start(now, [0x0b; 16], &b.key, device, chains::LOG, ephemeral);
    let Out::Send(Frame::Req(request)) = ask else {
        panic!("{ask:?}")
    };
    let mut approver = Approver::heard(now, request, b.id(), chains::LOG).unwrap();
    let acc = approver.shown(now, &a.key, KeyPair::from_secret(&[0x22; 32]));
    let [Out::Send(acc)] = acc.as_slice() else {
        panic!("{acc:?}")
    };
    let reveal = newcomer.heard(now, acc, Some(&a.key.public()), &b.key);
    let [Out::Send(rev), Out::Show(shown)] = reveal.as_slice() else {
        panic!("{reveal:?}")
    };
    assert_eq!(
        shown.to_string().replace(' ', ""),
        text(&fixture["sas"], "code")
    );
    let derived = approver.frame(rev);
    assert_eq!(derived, vec![Out::Show(*shown)]);
    let posted = approver.approve(*shown);
    let [Out::Post(record)] = posted.as_slice() else {
        panic!("{posted:?}")
    };
    assert_eq!(record, &b.record(&chains::LOG));
}

/// The public document lists every recorded value, so it cannot drift from the code.
#[test]
fn the_document_lists_every_vector() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../docs/trust.md");
    let doc: String = std::fs::read_to_string(path)
        .unwrap()
        .split_whitespace()
        .collect();
    let fixture = fixture();
    for vector in fixture["entries"].as_array().unwrap() {
        for key in ["E", "hash"] {
            let value = text(vector, key);
            assert!(
                doc.contains(value),
                "docs/trust.md lacks {} {key}",
                text(vector, "name")
            );
        }
    }
    for key in ["commit", "T", "code", "accSig", "pop", "eN", "eA"] {
        assert!(
            doc.contains(text(&fixture["sas"], key)),
            "docs/trust.md lacks {key}"
        );
    }
}
