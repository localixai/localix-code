//! What is followed is made out again only when the harnesses, the `PATH` or whether a client
//! listens changed (LXD-053): each of them changes it at once, a step that changed none of them
//! makes nothing out, and under random inputs (V1) a host follows what one that makes it out after
//! every step does, and asks the shell the same.

use std::collections::BTreeSet;

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ext::harnesses::HarnessStateKind;
use localixd_contracts::frame::ReqId;
use localixd_contracts::ids::HarnessId;
use proptest::prelude::*;

use super::{entry, world};
use crate::harnesses::{HarnessEntry, Pool};
use crate::host::{Host, Waiting};
use crate::io::{HarnessChange, ReadAnswer};
use crate::machine::{self, Caller, Machine, Reply};
use crate::{ConnId, World};

/// The daemon's own folder: nothing in it is followed.
const OWN: &str = "/home/x/.localixd";

/// Harness `name` with its command in `folder`.
fn installed(name: &str, folder: &str) -> HarnessEntry {
    let mut entry = entry(name, HarnessStateKind::Ready, "1.0.0");
    entry.checked.command = Some(format!("{folder}/{name}"));
    entry
}

fn listen(world: &mut World, conn: u64) {
    world.peers.open(ConnId::new(conn), DeviceGrant::owner());
    world
        .peers
        .initialized(ConnId::new(conn), crate::Speaks::Extension);
}

fn folders(places: &[&str]) -> BTreeSet<String> {
    places.iter().map(|place| (*place).to_owned()).collect()
}

#[test]
fn a_step_that_changed_nothing_makes_nothing_out() {
    let mut world = world(vec![installed("a", "/usr/bin")]);
    let mut host = Host::default();
    host.settle(&mut world);
    assert_eq!(host.places, folders(&["/usr/bin"]));
    // What a step makes out it puts here, so a mark left here says whether one did.
    let marked = folders(&["/usr/bin", "/marked"]);
    host.places.clone_from(&marked);
    host.settle(&mut world);
    listen(&mut world, 3);
    host.settle(&mut world);
    assert_eq!(host.places, marked, "made out with nothing changed");
}

#[test]
fn a_moved_command_a_new_path_and_the_first_and_last_listener_each_change_what_is_followed() {
    let pool = Pool::new(vec![installed("a", "/usr/bin")], None);
    let mut world = World::new("0".to_owned(), pool, 1, 0);
    let mut host = Host::new(Some(OWN.to_owned()));
    host.settle(&mut world);
    assert_eq!(host.places, folders(&[]), "nobody listens");
    listen(&mut world, 1);
    host.settle(&mut world);
    assert_eq!(host.places, folders(&["/usr/bin"]), "the first listener");
    world.pool.update(vec![installed("a", "/opt/a")]);
    host.settle(&mut world);
    assert_eq!(host.places, folders(&["/opt/a"]), "a command moved");
    host.path_read(vec!["/opt/bin".to_owned()]);
    host.settle(&mut world);
    assert_eq!(host.places, folders(&["/opt/a", "/opt/bin"]), "a new PATH");
    world.pool.update(Vec::new());
    assert!(
        world
            .pool
            .forget(&HarnessId::try_from("a".to_owned()).unwrap())
    );
    host.settle(&mut world);
    assert_eq!(host.places, folders(&["/opt/bin"]), "a harness taken away");
    world.peers.close(ConnId::new(1));
    host.settle(&mut world);
    assert_eq!(host.places, folders(&[]), "the last listener gone");
}

/// What the machine, the clients or the daemon does next.
#[derive(Debug, Clone)]
enum Step {
    /// A client connects; it does not listen before it said `initialize`.
    Open(u64),
    Initialize(u64),
    Close(u64),
    Path(Vec<usize>),
    Started(Vec<usize>),
    Heard(usize),
    /// Harness by its number taken away by a client.
    Remove(usize),
    /// The check or the change in flight ends, a check with these harnesses in these folders.
    Ends(Vec<(usize, usize)>),
    /// The check or the change in flight fails.
    Fails,
    /// Anything else the core takes: a streamed word.
    Nothing,
}

const NAMES: [&str; 3] = ["a", "b", "c"];
const FOLDERS: [&str; 6] = [
    "/usr/bin",
    "/opt/bin",
    "/home/x/bin",
    "/home/x/.localixd",
    "/home/x/.localixd/npm/bin",
    "relative",
];

fn step() -> impl Strategy<Value = Step> {
    let some = || prop::collection::vec(0..FOLDERS.len(), 0..4);
    let harnesses = prop::collection::vec((0..NAMES.len(), 0..FOLDERS.len()), 0..4);
    prop_oneof![
        1 => (1..4_u64).prop_map(Step::Open),
        3 => (1..4_u64).prop_map(Step::Initialize),
        1 => (1..4_u64).prop_map(Step::Close),
        1 => some().prop_map(Step::Path),
        1 => some().prop_map(Step::Started),
        2 => (0..FOLDERS.len()).prop_map(Step::Heard),
        1 => (0..NAMES.len()).prop_map(Step::Remove),
        4 => harnesses.prop_map(Step::Ends),
        1 => Just(Step::Fails),
        2 => Just(Step::Nothing),
    ]
}

fn id(at: usize) -> HarnessId {
    HarnessId::try_from(NAMES[at].to_owned()).unwrap()
}

fn paths(picked: &[usize]) -> Vec<String> {
    picked.iter().map(|at| FOLDERS[*at].to_owned()).collect()
}

/// A host with the world it runs in.
struct Side {
    host: Host,
    world: World,
}

impl Side {
    fn new() -> Self {
        let pool = Pool::new(vec![installed("a", "/usr/bin")], None);
        Self {
            host: Host::new(Some(OWN.to_owned())),
            world: World::new("0".to_owned(), pool, 1, 0),
        }
    }

    /// The check or the change in flight, taken to be answered.
    fn in_flight(&mut self) -> Option<Waiting> {
        let ask = self.world.asks.iter().find_map(|(ask, asked)| {
            matches!(
                asked.waiting,
                machine::Waiting::Host(Waiting::Refresh | Waiting::Change)
            )
            .then_some(*ask)
        })?;
        let asked = self.world.asks.remove(&ask)?;
        let machine::Waiting::Host(waiting) = asked.waiting else {
            return None;
        };
        Some(waiting)
    }

    fn take(&mut self, step: &Step) {
        let Self { host, world } = self;
        match step {
            Step::Open(conn) => world.peers.open(ConnId::new(*conn), DeviceGrant::owner()),
            Step::Initialize(conn) => listen(world, *conn),
            Step::Close(conn) => drop(world.peers.close(ConnId::new(*conn))),
            Step::Path(path) => host.path_read(paths(path)),
            Step::Started(path) => host.started(paths(path)),
            Step::Heard(place) => host.installed(FOLDERS[*place]),
            Step::Remove(at) => {
                let from = Caller {
                    conn: ConnId::new(1),
                    req: ReqId::new(1),
                };
                host.ask_change(from, HarnessChange::Remove { id: id(*at) });
            }
            Step::Ends(harnesses) => {
                let found = (harnesses.iter())
                    .map(|(at, folder)| installed(NAMES[*at], FOLDERS[*folder]))
                    .collect();
                self.ends(Ok(found));
            }
            Step::Fails => self.ends(Err("no".to_owned())),
            Step::Nothing => {}
        }
    }

    fn ends(&mut self, found: Result<Vec<HarnessEntry>, String>) {
        let Some(waiting) = self.in_flight() else {
            return;
        };
        let answer = if waiting == Waiting::Refresh {
            ReadAnswer::Harnesses(found)
        } else {
            ReadAnswer::HarnessChanged(
                found
                    .map(|_| Vec::new())
                    .map_err(crate::io::ChangeFailure::Failed),
            )
        };
        (self.host).answered(&mut self.world, waiting, Reply::Read(answer));
    }
}

proptest! {
    #![proptest_config(ProptestConfig {
        rng_seed: proptest::test_runner::RngSeed::Fixed(0x0f01_de25),
        cases: 512,
        ..ProptestConfig::default()
    })]

    #[test]
    fn a_host_follows_what_one_that_always_makes_it_out_does(
        steps in prop::collection::vec(step(), 1..60),
    ) {
        let (mut host, mut always) = (Side::new(), Side::new());
        for step in &steps {
            for side in [&mut host, &mut always] {
                side.take(step);
            }
            always.host.made_of = None;
            for side in [&mut host, &mut always] {
                side.host.settle(&mut side.world);
            }
            prop_assert_eq!(&host.host.places, &always.host.places, "after {:?}", step);
            let said = |side: &mut Side| format!("{:?}", std::mem::take(&mut side.world.out));
            prop_assert_eq!(said(&mut host), said(&mut always), "after {:?}", step);
        }
    }
}
