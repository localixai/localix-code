//! Unit tests of the trust logs over a store in a map: an entry taken and read back in pages, a
//! refusal and a conflict answered with the tip, a write that lost the store's race, a state
//! rebuilt from the store, and an enrollment key judged by the wall clock.

use super::{NotTaken, PAGE_MOST, TrustLog};
use crate::ports::{Appended, Place, TrustStore};
use crate::{Clock, StoreCall, StoreDown, ready};
use ed25519_dalek::{Signer as _, SigningKey, VerifyingKey};
use relay_domain::{
    Body, Change, Crypto, DeviceEntry, EnrollKey, Entry, KeyId, LogField, LogRefusal, LogText,
    Unsigned,
};
use relay_domain::{Sub, Timestamp};
use sha2::{Digest as _, Sha256};
use std::collections::BTreeMap;
use std::future::Future;
use std::pin::pin;
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll, Waker};

fn now_of<F: Future>(future: F) -> F::Output {
    match pin!(future).poll(&mut Context::from_waker(Waker::noop())) {
        Poll::Ready(out) => out,
        Poll::Pending => panic!("the fakes answer at once"),
    }
}

struct Real;

impl Crypto for Real {
    fn sha256(&self, bytes: &[u8]) -> [u8; 32] {
        Sha256::digest(bytes).into()
    }
    fn verify(&self, key: &[u8; 32], message: &[u8], signature: &[u8; 64]) -> bool {
        let signature = ed25519_dalek::Signature::from_bytes(signature);
        VerifyingKey::from_bytes(key).is_ok_and(|k| k.verify_strict(message, &signature).is_ok())
    }
}

struct Wall(u64);

impl Clock for Wall {
    fn now(&self) -> Timestamp {
        Timestamp::from_secs(self.0)
    }
}

/// An account's entries and their hashes.
type Log = Vec<(Vec<u8>, [u8; 32])>;

/// Entries by account, written only at the next `seq` after the entry they follow.
#[derive(Default)]
struct Store {
    logs: Mutex<BTreeMap<Sub, Log>>,
    down: Mutex<bool>,
}

impl TrustStore for Store {
    fn entries(&self, account: &Sub, after: u64, most: usize) -> StoreCall<'_, Vec<Vec<u8>>> {
        if *self.down.lock().unwrap() {
            return Box::pin(async { Err(StoreDown) });
        }
        let logs = self.logs.lock().unwrap();
        let log = logs.get(account).map_or(&[][..], Vec::as_slice);
        let after = usize::try_from(after).unwrap().min(log.len());
        ready(
            log[after..]
                .iter()
                .take(most)
                .map(|(e, _)| e.clone())
                .collect(),
        )
    }

    fn append<'a>(
        &'a self,
        account: &'a Sub,
        at: Place,
        entry: &'a [u8],
    ) -> StoreCall<'a, Appended> {
        let mut logs = self.logs.lock().unwrap();
        let log = logs.entry(account.clone()).or_default();
        let tip = log.last().map_or([0; 32], |(_, hash)| *hash);
        if usize::try_from(at.seq).unwrap() != log.len() + 1 || tip != at.prev {
            return ready(Appended::Taken);
        }
        log.push((entry.to_vec(), at.hash));
        ready(Appended::Written)
    }
}

fn public(seed: u8) -> [u8; 32] {
    SigningKey::from_bytes(&[seed; 32])
        .verifying_key()
        .to_bytes()
}

fn sign(seed: u8, message: &[u8]) -> [u8; 64] {
    SigningKey::from_bytes(&[seed; 32]).sign(message).to_bytes()
}

fn device(seed: u8) -> DeviceEntry {
    let name = LogText::new(LogField::Name, "d").unwrap();
    let platform = LogText::new(LogField::Platform, "linux").unwrap();
    let pop = sign(
        seed,
        &DeviceEntry::pop_message(&[7; 16], (&public(seed), &[seed; 32]), &name, &platform),
    );
    DeviceEntry {
        sign_pub: public(seed),
        noise_pub: [seed; 32],
        name,
        platform,
        pop,
    }
}

/// The entry at `seq` after the entry hashed `prev`, signed by `seed`.
fn entry(seq: u64, prev: [u8; 32], seed: u8, body: Body) -> Entry {
    let signer = KeyId::of_key(&Real, &public(seed));
    let unsigned = Unsigned {
        log_id: [7; 16],
        seq,
        prev,
        signer,
        body,
    };
    let signature = sign(seed, &unsigned.bytes());
    unsigned.signed(signature)
}

fn logs(now: u64) -> (TrustLog, Arc<Store>) {
    let store = Arc::new(Store::default());
    let log = TrustLog::new(Arc::clone(&store) as _, Arc::new(Real), Arc::new(Wall(now)));
    (log, store)
}

fn account() -> Sub {
    Sub::new("user-1")
}

#[test]
fn an_entry_is_taken_written_and_read_back() {
    let (log, store) = logs(0);
    let empty = now_of(log.page(&account(), 0)).unwrap();
    assert_eq!(
        (empty.state.seq(), empty.entries.len(), empty.more),
        (0, 0, false)
    );
    let genesis = entry(1, [0; 32], 1, Body::Genesis(device(1)));
    let taken = now_of(log.append(&account(), genesis.bytes())).unwrap();
    assert_eq!(
        taken.change,
        Change::Genesis(KeyId::of_key(&Real, &public(1)))
    );
    assert_eq!(taken.state.head(), &genesis.hash(&Real));
    let page = now_of(log.page(&account(), 0)).unwrap();
    assert_eq!(page.entries, [genesis.bytes().to_vec()]);
    assert_eq!(
        store.logs.lock().unwrap()[&account()][0].1,
        genesis.hash(&Real)
    );
    assert_eq!(
        now_of(log.page(&Sub::new("user-2"), 0)).unwrap().entries,
        [] as [Vec<u8>; 0]
    );
}

#[test]
fn a_refusal_and_a_stale_entry_are_answered() {
    let (log, _) = logs(0);
    let genesis = entry(1, [0; 32], 1, Body::Genesis(device(1)));
    now_of(log.append(&account(), genesis.bytes())).unwrap();
    let head = genesis.hash(&Real);
    let again = now_of(log.append(&account(), genesis.bytes()));
    assert_eq!(again, Err(NotTaken::Conflict { seq: 1, head }));
    let mut bytes = entry(2, head, 1, Body::AddDevice(device(2)))
        .bytes()
        .to_vec();
    *bytes.last_mut().unwrap() ^= 1;
    let forged = now_of(log.append(&account(), &bytes));
    assert_eq!(forged, Err(NotTaken::Refused(LogRefusal::BadSignature)));
    assert_eq!(
        now_of(log.append(&account(), b"short")),
        Err(NotTaken::Refused(LogRefusal::Malformed))
    );
}

#[test]
fn a_write_that_lost_the_stores_race_answers_the_winners_tip() {
    let (log, store) = logs(0);
    let genesis = entry(1, [0; 32], 1, Body::Genesis(device(1)));
    now_of(log.append(&account(), genesis.bytes())).unwrap();
    let head = genesis.hash(&Real);
    let winner = entry(2, head, 1, Body::AddDevice(device(2)));
    let at = Place {
        seq: 2,
        prev: head,
        hash: winner.hash(&Real),
    };
    now_of(store.append(&account(), at, winner.bytes())).unwrap();
    let loser = entry(2, head, 1, Body::AddDevice(device(3)));
    let lost = now_of(log.append(&account(), loser.bytes()));
    assert_eq!(
        lost,
        Err(NotTaken::Conflict {
            seq: 2,
            head: winner.hash(&Real)
        })
    );
    let state = now_of(log.state(&account())).unwrap();
    assert!(state.trusts(&KeyId::of_key(&Real, &public(2)).device()));
}

#[test]
fn the_state_is_built_from_the_store_and_a_broken_store_is_down() {
    let (log, store) = logs(0);
    let genesis = entry(1, [0; 32], 1, Body::Genesis(device(1)));
    let at = Place {
        seq: 1,
        prev: [0; 32],
        hash: genesis.hash(&Real),
    };
    now_of(store.append(&account(), at, genesis.bytes())).unwrap();
    assert_eq!(now_of(log.state(&account())).unwrap().seq(), 1);
    let (cold, store) = logs(0);
    *store.down.lock().unwrap() = true;
    assert_eq!(now_of(cold.state(&account())), Err(StoreDown));
    assert_eq!(
        now_of(cold.append(&account(), genesis.bytes())),
        Err(NotTaken::Down)
    );
    *store.down.lock().unwrap() = false;
    let mut broken = genesis.bytes().to_vec();
    *broken.last_mut().unwrap() ^= 1;
    store
        .logs
        .lock()
        .unwrap()
        .insert(account(), vec![(broken, [0; 32])]);
    assert_eq!(now_of(cold.state(&account())), Err(StoreDown));
}

#[test]
fn pages_hold_at_most_256_entries() {
    let (log, _) = logs(0);
    let mut tip = entry(1, [0; 32], 1, Body::Genesis(device(1)));
    now_of(log.append(&account(), tip.bytes())).unwrap();
    for seq in 2..=u64::try_from(PAGE_MOST).unwrap() + 2 {
        let name = LogText::new(LogField::Name, "n").unwrap();
        let next = entry(
            seq,
            tip.hash(&Real),
            1,
            Body::Rename(KeyId::of_key(&Real, &public(1)), name),
        );
        now_of(log.append(&account(), next.bytes())).unwrap();
        tip = next;
    }
    let first = now_of(log.page(&account(), 0)).unwrap();
    assert_eq!(
        (first.entries.len(), first.more, first.state.seq()),
        (PAGE_MOST, true, 258)
    );
    let rest = now_of(log.page(&account(), 256)).unwrap();
    assert_eq!((rest.entries.len(), rest.more), (2, false));
}

#[test]
fn an_enrollment_key_adds_until_its_expiry() {
    let key = EnrollKey {
        key_pub: public(3),
        expires_at: 1_000,
        label: LogText::new(LogField::Label, "ci").unwrap(),
    };
    for (now, expected) in [(999, true), (1_000, false)] {
        let (log, _) = logs(now);
        let genesis = entry(1, [0; 32], 1, Body::Genesis(device(1)));
        let keyed = entry(2, genesis.hash(&Real), 1, Body::EnrollKey(key.clone()));
        let add = entry(3, keyed.hash(&Real), 3, Body::AddDevice(device(2)));
        for e in [&genesis, &keyed] {
            now_of(log.append(&account(), e.bytes())).unwrap();
        }
        let taken = now_of(log.append(&account(), add.bytes()));
        assert_eq!(taken.is_ok(), expected, "at {now}");
        if !expected {
            assert_eq!(taken, Err(NotTaken::Expired));
            assert_eq!(now_of(log.state(&account())).unwrap().seq(), 2);
        }
    }
}
