//! The trust log's recorded vectors (the contract's "Vectors": keys from seeds of 32 equal bytes),
//! the same bytes localixd records, and the fixtures the trust module's tests share: real Ed25519
//! and SHA-256, devices and chains of entries.

use super::{Body, DeviceEntry, EnrollKey, Entry, KeyId, LogField, LogState, LogText, Unsigned};
use crate::Crypto;
use alloc::string::String;
use alloc::vec::Vec;
use ed25519_dalek::{Signer as _, SigningKey, VerifyingKey};
use sha2::{Digest as _, Sha256};

/// SHA-256 and strict Ed25519 by the adapters' own crates.
pub(crate) struct Real;

impl Crypto for Real {
    fn sha256(&self, bytes: &[u8]) -> [u8; 32] {
        Sha256::digest(bytes).into()
    }

    fn verify(&self, key: &[u8; 32], message: &[u8], signature: &[u8; 64]) -> bool {
        let signature = ed25519_dalek::Signature::from_bytes(signature);
        VerifyingKey::from_bytes(key)
            .is_ok_and(|key| key.verify_strict(message, &signature).is_ok())
    }
}

/// The vectors' log id.
pub(crate) const LOG: [u8; 16] = [0x0a; 16];

pub(crate) fn public(seed: u8) -> [u8; 32] {
    SigningKey::from_bytes(&[seed; 32])
        .verifying_key()
        .to_bytes()
}

pub(crate) fn noise(seed: u8) -> [u8; 32] {
    let secret = x25519_dalek::StaticSecret::from([seed; 32]);
    x25519_dalek::PublicKey::from(&secret).to_bytes()
}

pub(crate) fn id(seed: u8) -> KeyId {
    KeyId::of_key(&Real, &public(seed))
}

pub(crate) fn sign_with(seed: u8, message: &[u8]) -> [u8; 64] {
    SigningKey::from_bytes(&[seed; 32]).sign(message).to_bytes()
}

pub(crate) fn text(field: LogField, text: &str) -> LogText {
    LogText::new(field, text).unwrap()
}

/// A device of `log` with keys from these seeds and its own `pop`.
pub(crate) fn device(
    log: &[u8; 16],
    (seed, noise_seed): (u8, u8),
    name: &str,
    platform: &str,
) -> DeviceEntry {
    let name = text(LogField::Name, name);
    let platform = text(LogField::Platform, platform);
    let keys = (&public(seed), &noise(noise_seed));
    let pop = sign_with(seed, &DeviceEntry::pop_message(log, keys, &name, &platform));
    DeviceEntry {
        sign_pub: public(seed),
        noise_pub: noise(noise_seed),
        name,
        platform,
        pop,
    }
}

/// Device A of the vectors: `mac` on `macos`.
pub(crate) fn device_a() -> DeviceEntry {
    device(&LOG, (0x01, 0x11), "mac", "macos")
}

/// Device B of the vectors: `vps` on `linux`.
pub(crate) fn device_b() -> DeviceEntry {
    device(&LOG, (0x02, 0x12), "vps", "linux")
}

/// The entry after `prev` (none for the genesis) of `log`, saying `body`, signed by `seed`.
pub(crate) fn next(log: &[u8; 16], prev: Option<&Entry>, seed: u8, body: Body) -> Entry {
    let unsigned = Unsigned {
        log_id: *log,
        seq: prev.map_or(1, |p| p.unsigned().seq + 1),
        prev: prev.map_or([0; 32], |p| p.hash(&Real)),
        signer: id(seed),
        body,
    };
    let signature = sign_with(seed, &unsigned.bytes());
    unsigned.signed(signature)
}

/// Vector chain 1 to 3: genesis A, add B, rename B to `box`, remove B.
pub(crate) fn chain_one() -> Vec<Entry> {
    let genesis = next(&LOG, None, 0x01, Body::Genesis(device_a()));
    let add = next(&LOG, Some(&genesis), 0x01, Body::AddDevice(device_b()));
    let rename = next(
        &LOG,
        Some(&add),
        0x01,
        Body::Rename(id(0x02), text(LogField::Name, "box")),
    );
    let remove = next(&LOG, Some(&rename), 0x01, Body::Remove(id(0x02)));
    Vec::from([genesis, add, rename, remove])
}

/// The enrollment key of the vectors.
pub(crate) fn enroll_key() -> EnrollKey {
    EnrollKey {
        key_pub: public(0x03),
        expires_at: 1_767_225_600,
        label: text(LogField::Label, "ci"),
    }
}

/// Vector chain 4: genesis A, an enrollment key, B added by that key.
pub(crate) fn chain_two() -> Vec<Entry> {
    let genesis = next(&LOG, None, 0x01, Body::Genesis(device_a()));
    let key = next(&LOG, Some(&genesis), 0x01, Body::EnrollKey(enroll_key()));
    let add = next(&LOG, Some(&key), 0x03, Body::AddDevice(device_b()));
    Vec::from([genesis, key, add])
}

pub(crate) fn hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    bytes
        .iter()
        .flat_map(|b| [DIGITS[usize::from(b >> 4)], DIGITS[usize::from(b & 15)]])
        .map(char::from)
        .collect()
}

/// `U`, `E` and `hash` of an entry, as hex.
fn recorded(entry: &Entry) -> [String; 3] {
    [
        hex(entry.signed_part()),
        hex(entry.bytes()),
        hex(&entry.hash(&Real)),
    ]
}

#[test]
fn the_vectors_chains_are_taken_and_say_what_they_were_built_to() {
    let mut state = LogState::empty();
    for entry in chain_one() {
        state
            .apply(&Entry::parse(entry.bytes()).unwrap(), &Real)
            .unwrap();
    }
    assert_eq!(state.seq(), 4);
    assert_eq!(
        state.devices().keys().copied().collect::<Vec<_>>(),
        [id(0x01)]
    );
    let mut state = LogState::empty();
    for entry in chain_two() {
        state.apply(&entry, &Real).unwrap();
    }
    assert_eq!(state.keys()[&id(0x03)].consumed_by, Some(id(0x02)));
    assert_eq!(state.devices()[&id(0x02)].added_by, id(0x03));
}

#[test]
fn every_vector_entry_is_recorded_byte_for_byte() {
    let one = chain_one();
    let two = chain_two();
    let cases = [&one[0], &one[1], &one[2], &one[3], &two[1], &two[2]];
    for (entry, expected) in cases.into_iter().zip(ENTRIES) {
        assert_eq!(recorded(entry), expected.map(String::from));
    }
}

/// `U`, `E` and `hash` of the vectors' entries, in the contract's order.
const ENTRIES: [[&str; 3]; 6] = [
    // 1 genesis A.
    [
        concat!(
            "6c6f63616c69782d74727573742f31000a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0000000000000001",
            "00000000000000000000000000000000000000000000000000000000000000000134750f98bd59fc",
            "fc946da45aaabe933b008c8a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b4",
            "0f6f5c7b4e909bbe7ffe44c465a220037d608ee35897d31ef972f07f74892cb0f73f1300036d6163",
            "00056d61636f7344ed0b25cad0a350e7bb1069107392fbdc3c39f48c3db25d37cb9a7f053ae7a68a",
            "5338273e15ee832aa95a19a6cc664e2c5a43841bb4f984ef8e64814278fe05",
        ),
        concat!(
            "6c6f63616c69782d74727573742f31000a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0000000000000001",
            "00000000000000000000000000000000000000000000000000000000000000000134750f98bd59fc",
            "fc946da45aaabe933b008c8a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b4",
            "0f6f5c7b4e909bbe7ffe44c465a220037d608ee35897d31ef972f07f74892cb0f73f1300036d6163",
            "00056d61636f7344ed0b25cad0a350e7bb1069107392fbdc3c39f48c3db25d37cb9a7f053ae7a68a",
            "5338273e15ee832aa95a19a6cc664e2c5a43841bb4f984ef8e64814278fe053a0d6a5e54781d01d1",
            "2157c9cdd5cfb30ee4174860d42596d53847dcc2e533f17d1ec2abc8f4e9d855ca284fe69a054c02",
            "cfd675dd9ff7ea10721da6c1940800",
        ),
        "7dd75034de97ce5ba3e97c5af39f8e3a2d735af96b2b855693af0429d049cd0c",
    ],
    // 2 add_device B by A.
    [
        concat!(
            "6c6f63616c69782d74727573742f31000a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0000000000000002",
            "7dd75034de97ce5ba3e97c5af39f8e3a2d735af96b2b855693af0429d049cd0c0234750f98bd59fc",
            "fc946da45aaabe933b008c8139770ea87d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8f",
            "c9b394052a50773ac8d91773f2dc9662e12f0defe915e415b8a1c8e20a5a3d6ab2b8430003767073",
            "00056c696e7578cd76845f3430a2862fd1b41ad06b65610cdc1a0a7c5df4e163fec38e440a5bc93d",
            "e9e4c5ea49f4d92666e9686332cb2fd80658cb39d2e324576c2e25d52de70a",
        ),
        concat!(
            "6c6f63616c69782d74727573742f31000a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0000000000000002",
            "7dd75034de97ce5ba3e97c5af39f8e3a2d735af96b2b855693af0429d049cd0c0234750f98bd59fc",
            "fc946da45aaabe933b008c8139770ea87d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8f",
            "c9b394052a50773ac8d91773f2dc9662e12f0defe915e415b8a1c8e20a5a3d6ab2b8430003767073",
            "00056c696e7578cd76845f3430a2862fd1b41ad06b65610cdc1a0a7c5df4e163fec38e440a5bc93d",
            "e9e4c5ea49f4d92666e9686332cb2fd80658cb39d2e324576c2e25d52de70a162a065e74b8693bda",
            "c47ab1483a96059dae4adfccf8a764863c451e82cf331f2d1aeed78dc4e1cb21d662592c5252b2b4",
            "55304a003078eb474edc393ef3fd04",
        ),
        "8e1af80c9c01ed93f6649ff46b44ba37094ed4929c1595d241ade9b8d98d6c70",
    ],
    // 3 rename B to box by A.
    [
        concat!(
            "6c6f63616c69782d74727573742f31000a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0000000000000003",
            "8e1af80c9c01ed93f6649ff46b44ba37094ed4929c1595d241ade9b8d98d6c700434750f98bd59fc",
            "fc946da45aaabe933b00156a3803d5f059902a1c6dafbc9ba472920003626f78",
        ),
        concat!(
            "6c6f63616c69782d74727573742f31000a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0000000000000003",
            "8e1af80c9c01ed93f6649ff46b44ba37094ed4929c1595d241ade9b8d98d6c700434750f98bd59fc",
            "fc946da45aaabe933b00156a3803d5f059902a1c6dafbc9ba472920003626f78e8b38ae122947525",
            "2b5c319d3607eff7e05950ec9fa9897bdcf1f23e4655d94433dcdb4a01a107dbb1436cfac6e2780e",
            "d96d1e3b15b0cb092bc4b92cf3ba7a09",
        ),
        "0aaa7de0d84854d54c5a7059207d9fb5b5156cb08fdb9826dd517fa6ce902a77",
    ],
    // 3 remove B by A.
    [
        concat!(
            "6c6f63616c69782d74727573742f31000a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0000000000000004",
            "0aaa7de0d84854d54c5a7059207d9fb5b5156cb08fdb9826dd517fa6ce902a770334750f98bd59fc",
            "fc946da45aaabe933b00106a3803d5f059902a1c6dafbc9ba47292",
        ),
        concat!(
            "6c6f63616c69782d74727573742f31000a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0000000000000004",
            "0aaa7de0d84854d54c5a7059207d9fb5b5156cb08fdb9826dd517fa6ce902a770334750f98bd59fc",
            "fc946da45aaabe933b00106a3803d5f059902a1c6dafbc9ba4729255c40867b9c8d02181fcc29dcb",
            "6239c16892b01e8158155344e28d6cc4670b2eddc5e6b0922e7a8563a3161bac7b1a0a89d5fc58e2",
            "ef6e93af04b901d0d11707",
        ),
        "357bca15a18dd1740414d7162f94e01c995e8590b7e463beeea070744dedc8fc",
    ],
    // 4 enroll_key by A (second chain).
    [
        concat!(
            "6c6f63616c69782d74727573742f31000a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0000000000000002",
            "7dd75034de97ce5ba3e97c5af39f8e3a2d735af96b2b855693af0429d049cd0c0534750f98bd59fc",
            "fc946da45aaabe933b002ced4928c628d1c2c6eae90338905995612959273a5c63f93636c14614ac",
            "8737d1000000006955b90000026369",
        ),
        concat!(
            "6c6f63616c69782d74727573742f31000a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0000000000000002",
            "7dd75034de97ce5ba3e97c5af39f8e3a2d735af96b2b855693af0429d049cd0c0534750f98bd59fc",
            "fc946da45aaabe933b002ced4928c628d1c2c6eae90338905995612959273a5c63f93636c14614ac",
            "8737d1000000006955b900000263693208bebe63ebe88747d85cf5d8907c1ed9338e98eb4fd0f0a0",
            "c2ad0dc3e47403d753821dadc37dd5f6940eec282a40f4d3addaa7ca27303b813a24b160e54b0b",
        ),
        "3e5aa61f4de7e2aefba3df1f0ea3ee2ae7dfecdcb98e2f9cacef2d8072b677fd",
    ],
    // 4 add_device B by the enrollment key.
    [
        concat!(
            "6c6f63616c69782d74727573742f31000a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0000000000000003",
            "3e5aa61f4de7e2aefba3df1f0ea3ee2ae7dfecdcb98e2f9cacef2d8072b677fd02b62e867fa2f33a",
            "fe62d5d6b1642e1621008c8139770ea87d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8f",
            "c9b394052a50773ac8d91773f2dc9662e12f0defe915e415b8a1c8e20a5a3d6ab2b8430003767073",
            "00056c696e7578cd76845f3430a2862fd1b41ad06b65610cdc1a0a7c5df4e163fec38e440a5bc93d",
            "e9e4c5ea49f4d92666e9686332cb2fd80658cb39d2e324576c2e25d52de70a",
        ),
        concat!(
            "6c6f63616c69782d74727573742f31000a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0000000000000003",
            "3e5aa61f4de7e2aefba3df1f0ea3ee2ae7dfecdcb98e2f9cacef2d8072b677fd02b62e867fa2f33a",
            "fe62d5d6b1642e1621008c8139770ea87d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8f",
            "c9b394052a50773ac8d91773f2dc9662e12f0defe915e415b8a1c8e20a5a3d6ab2b8430003767073",
            "00056c696e7578cd76845f3430a2862fd1b41ad06b65610cdc1a0a7c5df4e163fec38e440a5bc93d",
            "e9e4c5ea49f4d92666e9686332cb2fd80658cb39d2e324576c2e25d52de70a55582d488b494fa301",
            "9a0f23c791ffe8165224c93e852918320d7bb79ef7fa5112ef12c0500fc28b33b5b02cc4d75bdb33",
            "cc82be0e001f5339bc527dbea89a05",
        ),
        "bde4b241cdab610b684118cf79a5b1eeded3383c232677c50000d8ee55ca58a0",
    ],
];
