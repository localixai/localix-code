//! Changes in a few folders, one inside another, through the whole core (V1): each folder's two
//! reads, the gate's and the family's, the owner's answers and the ends of the changes come in a
//! random order, and what the shell is asked for is what a plain list of the changes says may go.

use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use localixd_contracts::frame::{AskId, Inbound, ReqId, ToClient};
use localixd_contracts::ids::DeviceId;
use localixd_contracts::time::Now;
use proptest::prelude::*;
use serde_json::{Value, json};

use crate::access::ACCESS_ASK;
use crate::io::{FilesDone, FilesOp, FolderRead, ReadAnswer, ReadCall};
use crate::{Boot, ClientEvent, ConnId, Core, Effect, Input};

/// The folders as a client names them, and where each really is: one inside another, a link into
/// it, one apart, and one no device but the owner's may write in.
const FOLDERS: [(&str, &str); 5] = [
    ("/work", "/work"),
    ("/work/in", "/work/in"),
    ("/link", "/work/in"),
    ("/else", "/else"),
    ("/shut", "/shut"),
];
/// The owner's connection, which answers what the others' devices ask.
const OWNER: u64 = 1;
/// The connections that write: two that may, and one whose device asks for each change.
const WRITERS: [(u64, Decision); 3] = [
    (2, Decision::Allow),
    (3, Decision::Allow),
    (4, Decision::Ask),
];

/// Where a change is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum At {
    /// The gate reads its folder.
    Gate(AskId),
    /// The owner is asked.
    Owner(AskId),
    /// Its folder is read as it starts.
    Start(AskId),
    /// Its folder is known, and it waits its turn.
    Waits,
    /// The shell makes it.
    Runs(AskId),
}

#[derive(Debug, Clone, Copy)]
struct Change {
    req: u64,
    conn: u64,
    folder: (&'static str, &'static str),
    at: At,
}

impl Change {
    fn meets(&self, other: &Self) -> bool {
        let (one, other) = (self.folder.1, other.folder.1);
        one == other || (one.starts_with("/work") && other.starts_with("/work"))
    }
}

/// The core, and the changes not over yet in the order their places were taken.
struct Rig {
    core: Core,
    changes: Vec<Change>,
    next: u64,
    /// The changes answered with an error, and those made.
    refused: Vec<u64>,
    made: Vec<u64>,
}

impl Rig {
    fn new() -> Self {
        let core = Core::new(Boot {
            version: "0".to_owned(),
            harnesses: Vec::new(),
            default_harness: None,
            harness_idle_ms: 1,
            seed: 1,
            wall_ms: 0,
            access: crate::access::Settings::default(),
            facts: std::collections::BTreeMap::new(),
            learn_in: None,
            limits: std::collections::BTreeMap::new(),
            rules: std::collections::BTreeMap::new(),
            listed: Vec::new(),
            leftover: Vec::new(),
            asides: Vec::new(),
        });
        let mut rig = Self {
            core,
            changes: Vec::new(),
            next: 1,
            refused: Vec::new(),
            made: Vec::new(),
        };
        rig.open(OWNER, DeviceGrant::owner());
        for (conn, decision) in WRITERS {
            let mut grant = DeviceGrant::owner();
            grant.device = DeviceId::try_from(format!("device-{conn}")).unwrap();
            grant.folders = Some(["/work", "/link", "/else"].map(str::to_owned).into());
            grant.decisions = (grant.decisions).with(Capability::FilesWrite, decision);
            grant.decisions = (grant.decisions).with(Capability::DevicesManage, Decision::Deny);
            rig.open(conn, grant);
        }
        rig
    }

    fn feed(&mut self, input: Input) -> Vec<Effect> {
        self.core.on(Now::from_millis(1), input).collect()
    }

    fn request(&mut self, conn: u64, req: u64, method: &str, params: Value) -> Vec<Effect> {
        let frame = Inbound::Request {
            req: ReqId::new(req),
            method: method.to_owned(),
            params,
        };
        self.feed(Input::from_client(ConnId::new(conn), frame))
    }

    fn open(&mut self, conn: u64, grant: DeviceGrant) {
        let opened = ClientEvent::Opened(Box::new(grant));
        self.feed(Input::Client(ConnId::new(conn), opened));
        let ours = json!({ "_meta": localixd_contracts::meta::advertisement() });
        let info = json!({ "protocolVersion": 2, "capabilities": ours, "info": { "name": "t", "version": "0" } });
        self.request(conn, 0, "initialize", info);
    }

    /// `conn` makes a folder named after its request in `folder`.
    fn ask(&mut self, conn: u64, folder: (&'static str, &'static str)) -> Vec<Effect> {
        let req = self.next;
        self.next += 1;
        let params = json!({ "root": folder.0, "path": req.to_string() });
        let effects = self.request(conn, req, "_ai.localix/files/mkdir", params);
        let at = At::Gate(folder_read(&effects).unwrap());
        let change = Change {
            req,
            conn,
            folder,
            at,
        };
        self.changes.push(change);
        effects
    }

    /// What the change at `index` waits for comes: its folder's read, `lost` when nothing is
    /// there, the owner's answer, `lost` a no, or its end.
    fn goes_on(&mut self, index: usize, lost: bool) -> Vec<Effect> {
        let mut change = self.changes.remove(index);
        let read = |ask| {
            let there = FolderRead::Real(change.folder.1.to_owned());
            let folder = if lost { FolderRead::Missing } else { there };
            Input::Read(ask, ReadAnswer::Folder(folder))
        };
        let (place, next, effects) = match change.at {
            At::Gate(ask) => {
                let effects = self.feed(read(ask));
                let asked = owner_ask(&effects).map(At::Owner);
                (
                    index,
                    asked.or(folder_read(&effects).map(At::Start)),
                    effects,
                )
            }
            // Let through, it takes its place behind those that came since.
            At::Owner(ask) => {
                let answer = if lost { "deny" } else { "once" };
                let result = Ok(json!({ "answer": answer }));
                let answer = Inbound::Answer { ask, result };
                let effects = self.feed(Input::from_client(ConnId::new(OWNER), answer));
                let place = self.changes.len();
                (place, folder_read(&effects).map(At::Start), effects)
            }
            // A link that was read as nothing at the gate was decided by its own name.
            At::Start(ask) => {
                let effects = self.feed(read(ask));
                let refused = answered(&effects).contains(&(change.req, false));
                (index, (!refused).then_some(At::Waits), effects)
            }
            At::Runs(ask) => {
                let ended = ReadAnswer::Files(Ok(FilesDone::Changed));
                (index, None, self.feed(Input::Read(ask, ended)))
            }
            At::Waits => panic!("it waits for the others alone"),
        };
        if let Some(at) = next {
            change.at = at;
            self.changes.insert(place, change);
        }
        effects
    }

    /// `effects` ask the shell for just the changes the list says may go, in its order: each
    /// that waits, once none of its connection's before it has its folder unread, and none that
    /// meets it is before it or runs.
    fn settled(&mut self, effects: &[Effect]) {
        let mut sent = effects.iter().filter_map(|effect| {
            let Effect::Read(ask, ReadCall::Files(call)) = effect else {
                return None;
            };
            let FilesOp::Mkdir { path } = &call.op else {
                panic!("not a folder made: {call:?}");
            };
            Some((
                *ask,
                path.as_str().parse::<u64>().unwrap(),
                call.root.clone(),
            ))
        });
        for index in 0..self.changes.len() {
            let change = self.changes[index];
            let held = (self.changes.iter().enumerate()).any(|(at, other)| match other.at {
                At::Runs(_) => change.meets(other),
                At::Waits => at < index && change.meets(other),
                At::Gate(_) | At::Start(_) => at < index && change.conn == other.conn,
                At::Owner(_) => false,
            });
            if change.at == At::Waits && !held {
                let (ask, req, root) = sent.next().unwrap_or_else(|| panic!("held: {change:?}"));
                assert_eq!((req, root.as_str()), (change.req, change.folder.1));
                self.changes[index].at = At::Runs(ask);
            }
        }
        assert_eq!(sent.next(), None, "it may not go yet: {:?}", self.changes);
        for (req, made) in answered(effects) {
            if made {
                self.made.push(req);
            } else {
                self.refused.push(req);
            }
        }
    }
}

/// The folder read asked for in `effects`.
fn folder_read(effects: &[Effect]) -> Option<AskId> {
    effects.iter().find_map(|effect| {
        let Effect::Read(ask, ReadCall::Folder(_)) = effect else {
            return None;
        };
        Some(*ask)
    })
}

/// The question put to the owner in `effects`.
fn owner_ask(effects: &[Effect]) -> Option<AskId> {
    effects.iter().find_map(|effect| {
        let Effect::Client(_, ToClient::Ask { ask, method, .. }) = effect else {
            return None;
        };
        (*method == ACCESS_ASK).then_some(*ask)
    })
}

/// The changes answered in `effects`, and whether each was made.
fn answered(effects: &[Effect]) -> Vec<(u64, bool)> {
    let answer = |effect: &Effect| {
        let Effect::Client(_, ToClient::Answer { req, result }) = effect else {
            return None;
        };
        Some((req.get(), result.is_ok()))
    };
    effects.iter().filter_map(answer).collect()
}

proptest! {
    #![proptest_config(ProptestConfig {
        rng_seed: proptest::test_runner::RngSeed::Fixed(0x5eed_f11e),
        ..ProptestConfig::default()
    })]

    /// However the reads, the answers and the ends come, a change goes exactly when the list
    /// says, never two at once that meet, and each is answered once.
    #[test]
    fn changes_go_one_at_a_time_in_the_order_they_came(
        steps in proptest::collection::vec(
            (any::<bool>(), 0..3_usize, 0..5_usize, 0..6_u8, any::<prop::sample::Index>()), 1..60)
    ) {
        let mut rig = Rig::new();
        let mut steps = steps.into_iter();
        loop {
            let step = steps.next();
            let open: Vec<usize> = (0..rig.changes.len())
                .filter(|at| rig.changes[*at].at != At::Waits)
                .collect();
            let effects = match step {
                Some((true, conn, folder, ..)) => rig.ask(WRITERS[conn].0, FOLDERS[folder]),
                Some((false, _, _, lost, pick)) if !open.is_empty() => {
                    rig.goes_on(open[pick.index(open.len())], lost == 0)
                }
                Some(_) => continue,
                None if rig.changes.is_empty() => break,
                // The last come first, so the reads end in the other order.
                None => rig.goes_on(*open.last().expect("what waits, waits for another"), false),
            };
            rig.settled(&effects);
        }
        let mut over = [rig.refused, rig.made].concat();
        over.sort_unstable();
        prop_assert_eq!(over, (1..rig.next).collect::<Vec<u64>>());
    }
}
