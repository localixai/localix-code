//! The log's properties over random histories (V3): a relay's answer cut into any batches gives
//! one state; an entry changed in any byte is refused and changes nothing; reading what was
//! written gives it back, and whatever bytes read as an entry write back as the same bytes; a
//! shorter history, a fork or another log is a conflict, never taken. Seeded, so a failure repeats.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a failed property is the test's failure"
)]

#[path = "support/chains.rs"]
mod chains;

use chains::Fixed;
use localixd_e2e::device::DeviceKey;
use localixd_trust::{Body, Conflict, EnrollKey, Entry, KeyId, Limit, Log, Standing, Text};
use proptest::prelude::*;
use proptest::test_runner::{Config, RngSeed};

fn config(cases: u32) -> Config {
    Config {
        cases,
        rng_seed: RngSeed::Fixed(20_261_210),
        failure_persistence: None,
        ..Config::default()
    }
}

/// The devices a random history draws from: A first, then seven others.
fn pool() -> Vec<Fixed> {
    (0..8_u8)
        .map(|n| chains::fixed(0x40 + n, 0x50 + n, &format!("d{n}"), "linux"))
        .collect()
}

/// A history: genesis by the pool's first, then each step tried in turn and kept when the log
/// takes it (adds, removals, renames, enrolment keys and joins with them).
fn history(steps: &[(u8, u8, u8)]) -> (Log, Vec<Entry>) {
    let pool = pool();
    let mut log = Log::default();
    let first = &pool[0];
    log.append(Log::genesis(chains::LOG, first.record(&chains::LOG)).sign(&first.key))
        .unwrap();
    let mut keys: Vec<DeviceKey> = Vec::new();
    for &(kind, who, whom) in steps {
        let state = log.state().unwrap();
        let signers: Vec<&Fixed> = pool
            .iter()
            .filter(|d| state.devices().contains_key(&d.id()))
            .collect();
        let signer = signers[usize::from(who) % signers.len()];
        let target = &pool[usize::from(whom) % pool.len()];
        let (key, id, body) = match kind % 5 {
            0 => (
                &signer.key,
                signer.id(),
                Body::AddDevice(target.record(&chains::LOG)),
            ),
            1 => (&signer.key, signer.id(), Body::Remove(target.id())),
            2 => {
                let name = Text::new(&format!("n{whom}"), Limit::Name).unwrap();
                (&signer.key, signer.id(), Body::Rename(target.id(), name))
            }
            3 => {
                keys.push(DeviceKey::from_seed(&[0x80_u8.wrapping_add(whom); 32]));
                let enroll = EnrollKey {
                    key: keys.last().unwrap().public(),
                    expires_at: 1_767_225_600,
                    label: Text::new("ci", Limit::Label).unwrap(),
                };
                (&signer.key, signer.id(), Body::EnrollKey(enroll))
            }
            _ => match keys.get(usize::from(who) % keys.len().max(1)) {
                Some(key) => (
                    key,
                    KeyId::of(&key.public()),
                    Body::AddDevice(target.record(&chains::LOG)),
                ),
                None => continue,
            },
        };
        let entry = log.next(id, body).unwrap().sign(key);
        let _ = log.append(entry);
    }
    let entries = log.entries().to_vec();
    (log, entries)
}

fn steps() -> impl Strategy<Value = Vec<(u8, u8, u8)>> {
    prop::collection::vec(any::<(u8, u8, u8)>(), 0..24)
}

proptest! {
    #![proptest_config(config(64))]

    /// A relay's answer cut into any batches, each taken in turn, gives the log written.
    #[test]
    fn any_split_of_a_sync_gives_one_state(steps in steps(), cuts in prop::collection::vec(any::<u8>(), 0..6)) {
        let (written, entries) = history(&steps);
        let mut cuts: Vec<usize> = cuts.iter().map(|c| usize::from(*c) % (entries.len() + 1)).collect();
        cuts.push(entries.len());
        cuts.sort_unstable();
        let mut read = Log::default();
        let mut from = 0;
        for to in cuts {
            read.sync(written.head(), entries[from..to].to_vec()).unwrap();
            // A batch that repeats what the log holds changes nothing.
            read.sync(written.head(), entries[..to].to_vec()).unwrap();
            from = to;
        }
        prop_assert_eq!(&read, &written);
        prop_assert_eq!(read.standing(&written.head()), Standing::Same);
    }

    /// An entry changed in any one byte is refused, and the log is as it was.
    #[test]
    fn a_refused_entry_changes_nothing(steps in steps(), at in any::<u16>(), flip in 1..=255_u8) {
        let (mut log, _) = history(&steps);
        let state = log.state().unwrap();
        let signer = pool().into_iter().find(|d| state.devices().contains_key(&d.id())).unwrap();
        let name = Text::new("renamed", Limit::Name).unwrap();
        let entry = log.next(signer.id(), Body::Rename(signer.id(), name)).unwrap().sign(&signer.key);
        let mut bytes = entry.bytes().to_vec();
        let at = usize::from(at) % bytes.len();
        bytes[at] ^= flip;
        let before = log.clone();
        if let Ok(changed) = Entry::parse(&bytes) {
            prop_assert!(log.append(changed).is_err());
        }
        prop_assert_eq!(&log, &before);
        prop_assert!(log.append(entry).is_ok());
    }

    /// Reading what was written gives it back.
    #[test]
    fn parse_after_write_is_the_same_entry(steps in steps()) {
        let (_, entries) = history(&steps);
        for entry in entries {
            let read = Entry::parse(entry.bytes()).unwrap();
            prop_assert_eq!(read.bytes(), entry.bytes());
            prop_assert_eq!(read, entry);
        }
    }

    /// Whatever bytes read as an entry are its one form.
    #[test]
    fn whatever_reads_writes_back_the_same(bytes in prop::collection::vec(any::<u8>(), 0..1100)) {
        if let Ok(entry) = Entry::parse(&bytes) {
            prop_assert_eq!(entry.bytes(), &bytes[..]);
            prop_assert_eq!(entry.unsigned().bytes(), entry.signed_part());
        }
    }

    /// A shorter history, another one at a held place, or another log is refused, unchanged.
    #[test]
    fn a_rollback_or_a_fork_is_a_conflict(steps in steps()) {
        let (log, entries) = history(&steps);
        let Some(last) = entries.len().checked_sub(1).filter(|n| *n > 0) else { return Ok(()) };
        let shorter = Log::of(entries[..last].to_vec()).unwrap();
        let mut ours = log.clone();
        prop_assert_eq!(ours.sync(shorter.head(), Vec::new()), Err(Conflict::Shorter));
        let mut fork = shorter.clone();
        let a = &pool()[0];
        let name = Text::new("fork", Limit::Name).unwrap();
        let other = fork.next(a.id(), Body::Rename(a.id(), name)).unwrap().sign(&a.key);
        if fork.append(other.clone()).is_ok() && other != entries[last] {
            prop_assert_eq!(ours.sync(fork.head(), vec![other]), Err(Conflict::Forked));
            prop_assert_eq!(log.standing(&fork.head()), Standing::Split);
        }
        prop_assert_eq!(&ours, &log);
        prop_assert_eq!(log.standing(&shorter.head()), Standing::Ahead);
    }
}
