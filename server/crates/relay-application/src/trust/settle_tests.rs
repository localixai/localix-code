//! Unit tests of what a write came to: one that lost the store's race is answered the winner's tip
//! at the cost of the entries it missed, a state the store no longer holds is built again, one whose
//! answer was lost is taken when the log shows it, and one in doubt tells the devices it removed
//! once the log is read again, or once an entry loses to it when it came to the log only later.

use crate::ports::tests::{Store, now_of};
use crate::ports::{Place, TrustStore as _};
use crate::trust::tests::{Real, Wall, account, device, entry, logs, public, rename};
use crate::{NotTaken, StoreDown, TrustLog};
use relay_domain::{Body, Change, Crypto, Entry, KeyId, LogState};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, Weak};

/// `Real`, counting the signatures it checks.
#[derive(Default)]
struct Counting(AtomicUsize);

impl Counting {
    /// How many were checked since the last look.
    fn taken(&self) -> usize {
        self.0.swap(0, Ordering::SeqCst)
    }
}

impl Crypto for Counting {
    fn sha256(&self, bytes: &[u8]) -> [u8; 32] {
        Real.sha256(bytes)
    }
    fn verify(&self, key: &[u8; 32], message: &[u8], signature: &[u8; 64]) -> bool {
        self.0.fetch_add(1, Ordering::SeqCst);
        Real.verify(key, message, signature)
    }
}

/// Writes `next` after `tip` straight to the store, as another request would.
fn elsewhere(store: &Store, tip: &Entry, next: &Entry) {
    let at = Place {
        seq: next.unsigned().seq,
        prev: tip.hash(&Real),
        hash: next.hash(&Real),
    };
    now_of(store.append(&account(), at, next.bytes())).unwrap();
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
fn a_write_that_lost_the_race_checks_only_the_entries_it_missed() {
    let (store, crypto) = (Arc::new(Store::default()), Arc::new(Counting::default()));
    let log = TrustLog::new(
        Arc::clone(&store) as _,
        Arc::clone(&crypto) as _,
        Arc::new(Wall(0)),
    );
    let mut tip = entry(1, [0; 32], 1, Body::Genesis(device(1)));
    now_of(log.append(&account(), tip.bytes())).unwrap();
    for _ in 2..=50 {
        let next = rename(&tip, "n");
        now_of(log.append(&account(), next.bytes())).unwrap();
        tip = next;
    }
    let mut won = LogState::clone(&now_of(log.state(&account())).unwrap());
    let winner = rename(&tip, "winner");
    won.apply(&winner, &Real).unwrap();
    elsewhere(&store, &tip, &winner);
    crypto.taken();
    let lost = now_of(log.append(&account(), rename(&tip, "loser").bytes()));
    let head = winner.hash(&Real);
    assert_eq!(lost, Err(NotTaken::Conflict { seq: 51, head }));
    assert_eq!(crypto.taken(), 2, "its own entry and the one it missed");
    // The winner comes to its own cache write after the loser caught up.
    log.cache().written(&account(), &Arc::new(won));
    assert_eq!(now_of(log.state(&account())).unwrap().seq(), 51);
    assert_eq!(crypto.taken(), 0, "the state kept is not built again");
}

#[test]
fn a_state_the_store_no_longer_holds_is_built_again() {
    let (log, store) = logs(0);
    let genesis = entry(1, [0; 32], 1, Body::Genesis(device(1)));
    let (kept, other) = (rename(&genesis, "kept"), rename(&genesis, "other"));
    for e in [&genesis, &kept] {
        now_of(log.append(&account(), e.bytes())).unwrap();
    }
    // The rows changed beside the relay: another second entry.
    store
        .logs
        .lock()
        .unwrap()
        .get_mut(&account())
        .unwrap()
        .pop();
    elsewhere(&store, &genesis, &other);
    let head = other.hash(&Real);
    let lost = now_of(log.append(&account(), rename(&kept, "next").bytes()));
    assert_eq!(lost, Err(NotTaken::Conflict { seq: 2, head }));
    let next = now_of(log.append(&account(), rename(&other, "next").bytes()));
    assert_eq!(next.map(|taken| taken.state.seq()), Ok(3));
}

/// A log of the devices 1 and 2, and the entry that removes 2.
fn of_two() -> (TrustLog, Arc<Store>, Entry) {
    let (log, store) = logs(0);
    let genesis = entry(1, [0; 32], 1, Body::Genesis(device(1)));
    let add = entry(2, genesis.hash(&Real), 1, Body::AddDevice(device(2)));
    for e in [&genesis, &add] {
        now_of(log.append(&account(), e.bytes())).unwrap();
    }
    let gone = Body::Remove(KeyId::of_key(&Real, &public(2)));
    let removal = entry(3, add.hash(&Real), 1, gone);
    (log, store, removal)
}

/// The state `removal` makes of the log, and what it changes.
fn made(log: &TrustLog, removal: &Entry) -> (Arc<LogState>, LogState, Change) {
    let before = now_of(log.state(&account())).unwrap();
    let mut after = LogState::clone(&before);
    let change = after.apply(removal, &Real).unwrap();
    (before, after, change)
}

#[test]
fn an_entry_the_store_wrote_and_lost_the_answer_of_is_taken() {
    let (log, store, removal) = of_two();
    let laptop = KeyId::of_key(&Real, &public(2));
    *store.lost.lock().unwrap() = true;
    let taken = now_of(log.append(&account(), removal.bytes())).unwrap();
    assert_eq!(taken.change, Change::RemovedDevice(laptop));
    let state = now_of(log.state(&account())).unwrap();
    assert_eq!((state.seq(), state.trusts(&laptop.device())), (3, false));
}

#[test]
fn a_write_in_doubt_admits_by_no_older_state_and_tells_whom_it_removed_once() {
    let (log, store, removal) = of_two();
    let laptop = KeyId::of_key(&Real, &public(2)).device();
    *store.lost.lock().unwrap() = true;
    *store.down.lock().unwrap() = true;
    let answer = now_of(log.append(&account(), removal.bytes()));
    assert_eq!(answer, Err(NotTaken::Down));
    assert_eq!(now_of(log.state(&account())), Err(StoreDown));
    assert_eq!(log.settled(&account()), None, "not known yet");
    *store.down.lock().unwrap() = false;
    let state = now_of(log.state(&account())).unwrap();
    assert_eq!((state.seq(), state.trusts(&laptop)), (3, false));
    assert_eq!(log.settled(&account()), Some((state, vec![laptop])));
    assert_eq!(log.settled(&account()), None);
}

#[test]
fn a_write_in_doubt_that_never_was_removes_nobody() {
    let (log, store, removal) = of_two();
    *store.down.lock().unwrap() = true;
    // Lost on its way there: the store never had it.
    let (before, after, change) = made(&log, &removal);
    let person = account();
    let settled = log.settle(&person, Err(StoreDown), (&before, after), change);
    assert_eq!(now_of(settled), Err(NotTaken::Down));
    *store.down.lock().unwrap() = false;
    let state = now_of(log.state(&account())).unwrap();
    assert_eq!(log.settled(&account()), Some((state, vec![])));
    assert!(now_of(log.append(&account(), removal.bytes())).is_ok());
}

#[test]
fn a_lost_race_whose_winner_cannot_be_read_leaves_no_older_state() {
    let (log, store, removal) = of_two();
    let add = Entry::parse(&store.logs.lock().unwrap()[&account()][1].0).unwrap();
    elsewhere(&store, &add, &removal);
    *store.down.lock().unwrap() = true;
    let lost = now_of(log.append(&account(), rename(&add, "loser").bytes()));
    assert_eq!(lost, Err(NotTaken::Down));
    assert_eq!(now_of(log.state(&account())), Err(StoreDown));
}

#[test]
fn a_write_in_doubt_that_comes_after_the_log_was_read_back_is_told_by_the_entry_that_loses_to_it() {
    let (log, store, removal) = of_two();
    let laptop = KeyId::of_key(&Real, &public(2)).device();
    let (person, add) = (account(), store.logs.lock().unwrap()[&account()][1].clone());
    let (before, after, change) = made(&log, &removal);
    let settled = log.settle(&person, Err(StoreDown), (&before, after), change);
    assert_eq!(now_of(settled), Err(NotTaken::Down));
    let state = now_of(log.state(&account())).unwrap();
    assert_eq!(log.settled(&account()), Some((state, vec![])), "not there");
    elsewhere(&store, &Entry::parse(&add.0).unwrap(), &removal);
    let again = now_of(log.append(&account(), removal.bytes()));
    let head = removal.hash(&Real);
    assert_eq!(again, Err(NotTaken::Conflict { seq: 3, head }));
    let state = now_of(log.state(&account())).unwrap();
    assert_eq!((state.seq(), state.trusts(&laptop)), (3, false));
    assert_eq!(log.settled(&account()), Some((state, vec![laptop])));
    assert_eq!(log.settled(&account()), None);
}

/// `Real`, keeping a state read before the write as a reader would, at the first hash once armed.
#[derive(Default)]
struct Meanwhile(Mutex<Option<(Weak<TrustLog>, Arc<LogState>)>>);

impl Crypto for Meanwhile {
    fn sha256(&self, bytes: &[u8]) -> [u8; 32] {
        let armed = self.0.lock().unwrap().take();
        if let Some((log, older)) = armed {
            let log = log.upgrade().unwrap();
            let epoch = log.cache().epoch();
            log.cache().built(&account(), older, epoch);
        }
        Real.sha256(bytes)
    }
    fn verify(&self, key: &[u8; 32], message: &[u8], signature: &[u8; 64]) -> bool {
        Real.verify(key, message, signature)
    }
}

#[test]
fn an_entry_read_back_is_the_state_whatever_a_reader_kept_meanwhile() {
    let (_, store, removal) = of_two();
    let crypto = Arc::new(Meanwhile::default());
    let log = Arc::new(TrustLog::new(
        Arc::clone(&store) as _,
        Arc::clone(&crypto) as _,
        Arc::new(Wall(0)),
    ));
    let (person, add) = (account(), store.logs.lock().unwrap()[&account()][1].clone());
    let (before, after, change) = made(&log, &removal);
    elsewhere(&store, &Entry::parse(&add.0).unwrap(), &removal);
    *crypto.0.lock().unwrap() = Some((Arc::downgrade(&log), Arc::clone(&before)));
    let taken = now_of(log.settle(&person, Err(StoreDown), (&before, after), change));
    assert_eq!(taken.map(|taken| taken.state.seq()), Ok(3));
    assert!(crypto.0.lock().unwrap().is_none(), "the reader came");
    assert_eq!(now_of(log.state(&account())).unwrap().seq(), 3);
}
