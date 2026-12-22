//! The registry against a model (LS-EVID-3): links, replacements, unlinks, spares, stream
//! requests, claims and releases in any order. The model says, from plain maps, what each step
//! must answer: offline for a machine away or of another account, limited at either limit, the
//! spare taken before an `open`, a replaced link handed back with its spare and waiting clients.

use super::{Party, Refused, Route};
use crate::Sub;
use crate::{Arrival, ConnId, DeviceId, Handles, Hello, Limits, Registry, StreamId};
use alloc::collections::BTreeMap;
use alloc::format;
use alloc::vec::Vec;
use proptest::prelude::{
    Just, ProptestConfig, Strategy, prop_assert, prop_assert_eq, prop_oneof, proptest,
};

struct Plain;

impl Handles for Plain {
    type Link = u64;
    type Spare = u64;
    type Deliver = u64;
}

const LIMITS: Limits = Limits {
    streams_per_device: 3,
    machines_per_account: 2,
};

#[derive(Clone, Debug)]
enum Step {
    Link {
        account: u8,
        device: u8,
    },
    Unlink {
        device: u8,
        stale: bool,
    },
    Spare {
        device: u8,
    },
    Connect {
        account: u8,
        machine: u8,
        client: u8,
    },
    Claim,
    Release {
        pick: usize,
    },
}

fn step() -> impl Strategy<Value = Step> {
    let small = || 0..5u8;
    prop_oneof![
        (0..3u8, small()).prop_map(|(account, device)| Step::Link { account, device }),
        (small(), proptest::bool::ANY).prop_map(|(device, stale)| Step::Unlink { device, stale }),
        small().prop_map(|device| Step::Spare { device }),
        (0..3u8, small(), small()).prop_map(|(account, machine, client)| Step::Connect {
            account,
            machine,
            client
        }),
        Just(Step::Claim),
        (0..8usize).prop_map(|pick| Step::Release { pick }),
    ]
}

/// What the registry should hold, as plain values; streams by (account, device).
#[derive(Default)]
struct Model {
    /// Device to (account, link connection).
    linked: BTreeMap<u8, (u8, u64)>,
    spares: BTreeMap<u8, u64>,
    streams: BTreeMap<(u8, u8), u32>,
    open: Vec<(u8, u8, u8)>,
    pending: Vec<(u8, StreamId, u64)>,
}

fn device(n: u8) -> DeviceId {
    DeviceId::of_key_digest(&[n; 32])
}

fn account(n: u8) -> Sub {
    Sub::new(format!("account-{n}"))
}

fn party((a, d): (u8, u8)) -> Party {
    Party::Member(account(a), device(d))
}

fn hello() -> Hello {
    Hello::new("n", "h", "v", [0; 32]).unwrap()
}

struct Run {
    registry: Registry<Plain>,
    model: Model,
    next: u64,
}

impl Run {
    fn link(&mut self, a: u8, d: u8) -> Result<(), proptest::test_runner::TestCaseError> {
        self.next += 1;
        let arrival = Arrival {
            grant: None,
            account: account(a),
            device: device(d),
            conn: ConnId::new(self.next),
            hello: hello(),
            since: 0,
            link: self.next,
        };
        let held = self
            .model
            .linked
            .values()
            .filter(|(acc, _)| *acc == a)
            .count();
        let here = self.model.linked.get(&d).is_some_and(|(acc, _)| *acc == a);
        match self.registry.link(arrival) {
            Err(refused) => prop_assert!(refused == Refused::Limited && !here && held >= 2),
            Ok(left) => {
                let old = self.model.linked.insert(d, (a, self.next));
                prop_assert_eq!(left.as_ref().map(|l| l.link), old.map(|(_, conn)| conn));
                prop_assert_eq!(left.and_then(|l| l.spare), self.model.spares.remove(&d));
                self.model.pending.retain(|(m, _, _)| *m != d);
            }
        }
        Ok(())
    }

    fn unlink(&mut self, d: u8, stale: bool) -> Result<(), proptest::test_runner::TestCaseError> {
        let conn = self
            .model
            .linked
            .get(&d)
            .map_or(0, |(_, c)| if stale { c + 1000 } else { *c });
        let left = self.registry.unlink(&device(d), ConnId::new(conn));
        let goes = !stale && self.model.linked.contains_key(&d);
        prop_assert_eq!(left.is_some(), goes);
        if goes {
            self.model.linked.remove(&d);
            self.model.spares.remove(&d);
            let waiting: Vec<u64> = self
                .model
                .pending
                .iter()
                .filter(|p| p.0 == d)
                .map(|p| p.2)
                .collect();
            prop_assert_eq!(left.map(|l| l.pending), Some(waiting));
            self.model.pending.retain(|(m, _, _)| *m != d);
        }
        Ok(())
    }

    fn spare(&mut self, d: u8) -> Result<(), proptest::test_runner::TestCaseError> {
        self.next += 1;
        let offered = self
            .registry
            .offer_spare(&device(d), ConnId::new(self.next), self.next);
        if self.model.linked.contains_key(&d) {
            prop_assert_eq!(offered.ok(), Some(self.model.spares.insert(d, self.next)));
        } else {
            prop_assert_eq!(offered.err(), Some(self.next));
        }
        Ok(())
    }

    fn connect(&mut self, a: u8, m: u8, c: u8) -> Result<(), proptest::test_runner::TestCaseError> {
        self.next += 1;
        let id = StreamId::from_random(&u128::from(self.next).to_be_bytes());
        let routed =
            self.registry
                .connect(&account(a), (&device(m), &device(c)), id.clone(), self.next);
        let count = |d: u8| self.model.streams.get(&(a, d)).copied().unwrap_or(0);
        let both = if m == c { 2 } else { 1 };
        let expected = if self.model.linked.get(&m).is_none_or(|(acc, _)| *acc != a) {
            Err(Refused::Offline)
        } else if count(m) + both > 3 || count(c) + 1 > 3 {
            Err(Refused::Limited)
        } else {
            Ok(self.model.spares.remove(&m))
        };
        match (routed, expected) {
            (Err(got), Err(want)) => prop_assert_eq!(got, want),
            (Ok(Route::Spare(spare)), Ok(Some(want))) => {
                prop_assert_eq!(spare, want);
                self.open_pairing(a, m, c);
            }
            (Ok(Route::Open(link)), Ok(None)) => {
                prop_assert_eq!(Some(link), self.model.linked.get(&m).map(|l| l.1));
                self.model.pending.push((m, id, self.next));
                self.open_pairing(a, m, c);
            }
            (Ok(_) | Err(_), _) => prop_assert!(false, "connect answered otherwise than the model"),
        }
        Ok(())
    }

    fn open_pairing(&mut self, a: u8, m: u8, c: u8) {
        for d in [m, c] {
            *self.model.streams.entry((a, d)).or_default() += 1;
        }
        self.model.open.push((a, m, c));
    }
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 512, ..ProptestConfig::default() })]

    #[test]
    fn the_registry_answers_as_the_model_does(steps in proptest::collection::vec(step(), 1..60)) {
        let mut run = Run { registry: Registry::new(LIMITS), model: Model::default(), next: 0 };
        for step in steps {
            match step {
                Step::Link { account, device } => run.link(account, device)?,
                Step::Unlink { device, stale } => run.unlink(device, stale)?,
                Step::Spare { device } => run.spare(device)?,
                Step::Connect { account, machine, client } => run.connect(account, machine, client)?,
                Step::Claim => {
                    if let Some((m, id, deliver)) = run.model.pending.first().cloned() {
                        prop_assert_eq!(run.registry.claim(&device(m), &id), Some(deliver));
                        prop_assert_eq!(run.registry.claim(&device(m), &id), None);
                        run.model.pending.remove(0);
                    }
                }
                Step::Release { pick } => {
                    if !run.model.open.is_empty() {
                        let (a, m, c) = run.model.open.remove(pick % run.model.open.len());
                        run.registry.release(&party((a, m)), &party((a, c)));
                        for d in [m, c] {
                            *run.model.streams.entry((a, d)).or_default() -= 1;
                        }
                    }
                }
            }
            for counted in (0..3u8).flat_map(|a| (0..5u8).map(move |d| (a, d))) {
                let want = run.model.streams.get(&counted).copied().unwrap_or(0);
                prop_assert_eq!(run.registry.streams_of(&party(counted)), want);
                prop_assert!(want <= 3);
            }
            for a in 0..3u8 {
                let listed = run.registry.machines(&account(a)).len();
                prop_assert_eq!(listed, run.model.linked.values().filter(|l| l.0 == a).count());
                prop_assert!(listed <= 2);
            }
        }
    }
}

#[test]
fn a_device_s_streams_count_in_each_account_apart() {
    let mut registry = Registry::<Plain>::new(LIMITS);
    for (a, m) in [(0, 0), (1, 1)] {
        let arrival = Arrival {
            grant: None,
            account: account(a),
            device: device(m),
            conn: ConnId::new(u64::from(m)),
            hello: hello(),
            since: 0,
            link: u64::from(m),
        };
        assert!(registry.link(arrival).is_ok());
    }
    let shared = device(4);
    let mut connect = |a: u8, n: u8| {
        let id = StreamId::from_random(&[n; 16]);
        let pair = (&device(a), &shared);
        registry.connect(&account(a), pair, id, 0).err()
    };
    for n in 0..3 {
        assert_eq!(connect(0, n), None);
    }
    assert_eq!(connect(0, 3), Some(Refused::Limited));
    assert_eq!(connect(1, 4), None, "another account's streams are its own");
}
