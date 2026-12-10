//! The fake relay's trust log held to the recorded vectors: the chains taken entry by entry with
//! their hashes, and the refusals the relay answers (a second genesis, a stale tip, an expired
//! key, a bad signature), read by this reader and not the daemon's.

use super::{AccountLog, Refused, hex};
use serde_json::Value;

/// The trust log's recorded vectors, each chain posted in order: every entry taken, each
/// hash the recorded one, read by this reader and not the daemon's.
#[test]
fn the_recorded_chains_are_taken_with_their_hashes() {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../trust/tests/fixtures/vectors.json"
    );
    let vectors: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let entries = vectors["entries"].as_array().unwrap();
    let bytes = |entry: &Value| {
        let text = entry["E"].as_str().unwrap().as_bytes();
        (text.chunks(2))
            .map(|pair| u8::from_str_radix(std::str::from_utf8(pair).unwrap(), 16).unwrap())
            .collect::<Vec<u8>>()
    };
    let genesis = &entries[0];
    for chain in ["first", "second"] {
        let mut log = AccountLog::default();
        let mut posted = vec![genesis];
        posted.extend(
            entries
                .iter()
                .skip(1)
                .filter(|entry| entry["chain"] == chain),
        );
        for entry in posted {
            log.post(&bytes(entry), 1_767_225_599).unwrap();
            assert_eq!(hex(&log.head), entry["hash"].as_str().unwrap());
        }
    }
    let mut log = AccountLog::default();
    log.post(&bytes(genesis), 0).unwrap();
    assert_eq!(
        log.post(&bytes(genesis), 0),
        Err(Refused::Bad("genesis_exists"))
    );
    let mut raced = log.clone();
    raced.post(&bytes(&entries[1]), 0).unwrap();
    assert_eq!(raced.post(&bytes(&entries[1]), 0), Err(Refused::Stale));
    let key = &entries[4];
    log.post(&bytes(key), 0).unwrap();
    let by_key = bytes(&entries[5]);
    assert_eq!(
        log.clone().post(&by_key, 1_767_225_600),
        Err(Refused::Bad("expired"))
    );
    let mut flipped = by_key.clone();
    let last = flipped.len() - 1;
    flipped[last] ^= 1;
    assert_eq!(log.post(&flipped, 0), Err(Refused::Bad("bad_signature")));
    log.post(&by_key, 0).unwrap();
    assert!(log.trusts("6a3803d5f059902a1c6dafbc9ba47292"));
}
