//! The test's core, machine and store: a core with no harness; a machine where every folder is
//! its own project unless the test says otherwise (a folder inside a repository, the home, one
//! missing); a store that keeps the list it is told (or refuses); and what each client was sent
//! and the roots the files family keeps warm, kept until the test takes them.

use std::collections::{BTreeMap, BTreeSet};

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::acp::Error;
use localixd_contracts::ext::files::FilesChanged;
use localixd_contracts::frame::{Inbound, ReqId, ToClient};
use localixd_contracts::store::ProjectRecord;
use localixd_contracts::time::Now;
use localixd_core::{
    Boot, ClientEvent, ConnId, Core, Effect, FolderRead, Input, ListingCall, ProjectRead,
    ReadAnswer, ReadCall, RootKind, StoreAnswer, StoreCall, WatchCall, WatchEvent,
};
use serde_json::{Value, json};

pub(crate) const LIST: &str = "_ai.localix/projects/list";
pub(crate) const OPEN: &str = "_ai.localix/projects/open";
pub(crate) const CLOSE: &str = "_ai.localix/projects/close";
pub(crate) const PIN: &str = "_ai.localix/projects/pin";
pub(crate) const FORGET: &str = "_ai.localix/projects/forget";
pub(crate) const CHANGED: &str = "_ai.localix/projects/changed";

/// What a client was sent.
#[derive(Debug, PartialEq)]
pub(crate) enum Got {
    Answer(ReqId, Result<Value, Error>),
    Note(&'static str, Value),
}

/// A core over a fake machine and store, with what each client was sent.
pub(crate) struct Rig {
    core: Core,
    next_conn: u64,
    next_req: u64,
    got: BTreeMap<ConnId, Vec<Got>>,
    /// What the machine says a folder is, by the path a call named; any other is its own root.
    pub(crate) machine: BTreeMap<String, ProjectRead>,
    /// What the store holds.
    pub(crate) kept: Vec<ProjectRecord>,
    /// How many writes the store was asked for.
    pub(crate) writes: usize,
    pub(crate) refuse: bool,
    /// The roots followed by the one files watch.
    pub(crate) followed: BTreeSet<String>,
    /// The roots whose listing is kept warm.
    pub(crate) warm: BTreeSet<String>,
    /// Every listing call, in order, until the test takes them.
    pub(crate) listings: Vec<ListingCall>,
}

impl Rig {
    pub(crate) fn new() -> Self {
        Self::starting_with(Vec::new())
    }

    /// A daemon that starts with `kept`, as the store has it at boot.
    pub(crate) fn starting_with(kept: Vec<ProjectRecord>) -> Self {
        let boot = Boot {
            version: "0.1.0".to_owned(),
            harnesses: Vec::new(),
            default_harness: None,
            harness_idle_ms: localixd_core::harnesses::IDLE_MS,
            seed: 5,
            wall_ms: 1_765_000_000_000,
            access: localixd_core::access::Settings::default(),
            facts: BTreeMap::new(),
            learn_in: None,
            limits: BTreeMap::new(),
            rules: BTreeMap::new(),
            listed: Vec::new(),
            leftover: Vec::new(),
            asides: Vec::new(),
        };
        Self {
            core: Core::new(boot).with_projects(kept.clone()),
            next_conn: 0,
            next_req: 0,
            got: BTreeMap::new(),
            machine: BTreeMap::new(),
            kept,
            writes: 0,
            refuse: false,
            followed: BTreeSet::new(),
            warm: BTreeSet::new(),
            listings: Vec::new(),
        }
    }

    /// The daemon started again over what the store kept.
    pub(crate) fn restarted(self) -> Self {
        Self::starting_with(self.kept)
    }

    fn read(&self, path: String) -> ProjectRead {
        self.machine
            .get(&path)
            .cloned()
            .unwrap_or(ProjectRead::Root {
                path,
                repo: false,
                kind: RootKind::Folder,
            })
    }

    fn write(&mut self, projects: Vec<ProjectRecord>) -> StoreAnswer {
        self.writes += 1;
        if self.refuse {
            return StoreAnswer::Failed("disk full".to_owned());
        }
        self.kept = projects;
        StoreAnswer::Done
    }

    fn watched(&mut self, call: WatchCall) {
        match call {
            WatchCall::FollowFiles { root } => assert!(self.followed.insert(root), "one watch"),
            WatchCall::UnfollowFiles { root } => assert!(self.followed.remove(&root)),
            WatchCall::FollowInstall { .. } | WatchCall::UnfollowInstall { .. } => {}
        }
    }

    fn listing(&mut self, call: ListingCall) {
        match &call {
            ListingCall::Warm { root } => assert!(self.warm.insert(root.clone()), "warmed once"),
            ListingCall::Cool { root } => assert!(self.warm.remove(root), "cooled once"),
            ListingCall::Stale { root } => assert!(self.warm.contains(root), "stale while warm"),
        }
        self.listings.push(call);
    }

    pub(crate) fn feed(&mut self, input: Input) {
        let effects: Vec<Effect> = self.core.on(Now::from_millis(1), input).collect();
        let mut back = Vec::new();
        for effect in effects {
            match effect {
                Effect::Client(conn, ToClient::Answer { req, result }) => {
                    let got = Got::Answer(req, result.map(|json| json.value()));
                    self.got.entry(conn).or_default().push(got);
                }
                Effect::Client(conn, ToClient::Notify { method, params }) => {
                    let got = Got::Note(method, params.value());
                    self.got.entry(conn).or_default().push(got);
                }
                Effect::Store(ask, StoreCall::SetProjects(projects)) => {
                    back.push(Input::Store(ask, self.write(projects)));
                }
                // Every folder the gate reads is real by the path it was named by.
                Effect::Read(ask, ReadCall::Folder(path)) => {
                    back.push(Input::Read(ask, ReadAnswer::Folder(FolderRead::Real(path))));
                }
                Effect::Read(ask, ReadCall::Project(path)) => {
                    back.push(Input::Read(ask, ReadAnswer::Project(self.read(path))));
                }
                Effect::Watch(call) => self.watched(call),
                Effect::Listing(call) => self.listing(call),
                Effect::Client(..)
                | Effect::CloseClient(_)
                | Effect::Spawn(_)
                | Effect::Harness(..)
                | Effect::Stop(_)
                | Effect::Store(..)
                | Effect::Read(..)
                | Effect::Git(..)
                | Effect::Log(_)
                | Effect::Exit
                | Effect::Devices(..)
                | Effect::Screens(..)
                | Effect::Account(..)
                | Effect::Terminal(_)
                | Effect::Computer(_)
                | Effect::Mcp(..)
                | Effect::FollowLog(_) => {}
            }
        }
        for input in back {
            self.feed(input);
        }
    }

    /// A client of `grant` that said `initialize` with the extension.
    pub(crate) fn client_of(&mut self, grant: DeviceGrant) -> ConnId {
        self.next_conn += 1;
        let conn = ConnId::new(self.next_conn);
        self.feed(Input::Client(conn, ClientEvent::Opened(Box::new(grant))));
        let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
        self.request(
            conn,
            "initialize",
            json!({ "protocolVersion": 2, "capabilities": capabilities,
                    "info": { "name": "t", "version": "0" } }),
        );
        self.got.remove(&conn);
        conn
    }

    pub(crate) fn client(&mut self) -> ConnId {
        self.client_of(DeviceGrant::owner())
    }

    /// The client gone.
    pub(crate) fn gone(&mut self, conn: ConnId) {
        self.feed(Input::Client(conn, ClientEvent::Closed));
        self.got.remove(&conn);
    }

    /// The one watch of `root` said `dirs` changed (`None`: too much to say), or let it go.
    pub(crate) fn changed(&mut self, root: &str, dirs: Option<Vec<String>>, dropped: bool) {
        if dropped {
            self.followed.remove(root);
        }
        let change = FilesChanged {
            root: root.to_owned(),
            dirs,
            git: false,
            dropped: dropped.then_some(true),
        };
        self.feed(Input::Watch(WatchEvent::Files(change)));
    }

    pub(crate) fn request(&mut self, conn: ConnId, method: &str, params: Value) -> ReqId {
        self.next_req += 1;
        let req = ReqId::new(self.next_req);
        let frame = Inbound::Request {
            req,
            method: method.to_owned(),
            params,
        };
        self.feed(Input::from_client(conn, frame));
        req
    }

    /// `method` asked by `conn` with `params`, and its answer.
    pub(crate) fn ask(
        &mut self,
        conn: ConnId,
        method: &str,
        params: Value,
    ) -> Result<Value, Error> {
        let req = self.request(conn, method, params);
        let got = self.got.get(&conn).map_or(&[][..], Vec::as_slice);
        answer_to(got, req).unwrap()
    }

    pub(crate) fn open(&mut self, conn: ConnId, path: &str) -> Result<Value, Error> {
        self.ask(conn, OPEN, json!({ "path": path }))
    }

    pub(crate) fn close(&mut self, conn: ConnId, path: &str) {
        self.ask(conn, CLOSE, json!({ "path": path })).unwrap();
    }

    pub(crate) fn pin(&mut self, conn: ConnId, path: &str, pinned: bool) -> Result<Value, Error> {
        self.ask(conn, PIN, json!({ "path": path, "pinned": pinned }))
    }

    pub(crate) fn forget(&mut self, conn: ConnId, path: &str) -> Result<Value, Error> {
        self.ask(conn, FORGET, json!({ "path": path }))
    }

    /// The roots of the list `conn` reads, in order, each with whether it is pinned.
    pub(crate) fn list(&mut self, conn: ConnId) -> Vec<(String, bool)> {
        let listed = self.ask(conn, LIST, json!({})).unwrap();
        roots(&listed["projects"])
    }

    /// Takes what `conn` was sent.
    pub(crate) fn drain(&mut self, conn: ConnId) -> Vec<Got> {
        self.got.remove(&conn).unwrap_or_default()
    }
}

/// The answer to `req` among what a client was sent.
pub(crate) fn answer_to(got: &[Got], req: ReqId) -> Option<Result<Value, Error>> {
    got.iter().find_map(|got| match got {
        Got::Answer(of, result) if *of == req => Some(result.clone()),
        Got::Answer(..) | Got::Note(..) => None,
    })
}

/// The lists `projects/changed` told, in order, as [`roots`].
pub(crate) fn told(got: &[Got]) -> Vec<Vec<(String, bool)>> {
    got.iter()
        .filter_map(|got| match got {
            Got::Note(CHANGED, params) => Some(roots(&params["projects"])),
            Got::Note(..) | Got::Answer(..) => None,
        })
        .collect()
}

/// A list of projects on the wire as its roots, each with whether it is pinned.
pub(crate) fn roots(projects: &Value) -> Vec<(String, bool)> {
    projects
        .as_array()
        .unwrap()
        .iter()
        .map(|project| {
            let path = project["path"].as_str().unwrap().to_owned();
            (path, project["pinned"].as_bool().unwrap())
        })
        .collect()
}

pub(crate) fn code(error: &Error) -> i32 {
    i32::from(error.code)
}
