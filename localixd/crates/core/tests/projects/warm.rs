//! Projects kept warm (E5), a module of `projects.rs`: a root some client holds open, on the
//! list and not the home is followed by the one files watch and its search listing kept; it
//! cools when no client holds it (each closed it, or went away) or it leaves the list; a change
//! under it marks the listing stale, a change under `.git` alone does not, and a watch the shell
//! let go cools it until the next open. Against a simple model (V1): whatever clients open,
//! close, pin, forget and leave, the list is the model's order and the warm roots are exactly the
//! held, listed ones.

use std::collections::{BTreeMap, BTreeSet};

use super::rig::Rig;
use localixd_core::{ConnId, ListingCall, ProjectRead, RootKind};
use proptest::prelude::*;
use proptest::test_runner::{Config, RngSeed};

fn set(roots: &[&str]) -> BTreeSet<String> {
    roots.iter().map(|&root| root.to_owned()).collect()
}

fn stale(root: &str) -> ListingCall {
    ListingCall::Stale {
        root: root.to_owned(),
    }
}

#[test]
fn a_root_opened_is_warm_until_the_last_client_holding_it_lets_go() {
    let mut rig = Rig::new();
    let (one, two) = (rig.client(), rig.client());
    rig.open(one, "/w/app").unwrap();
    assert_eq!(rig.warm, set(&["/w/app"]));
    assert_eq!(rig.followed, set(&["/w/app"]), "followed by the one watch");
    rig.open(two, "/w/app").unwrap();
    rig.close(one, "/w/app");
    assert_eq!(rig.warm, set(&["/w/app"]), "the other still holds it");
    rig.gone(two);
    assert_eq!(rig.warm, set(&[]));
    assert_eq!(rig.followed, set(&[]));
    assert_eq!(rig.list(one).len(), 1, "cooling forgets nothing");
}

#[test]
fn closing_a_root_one_never_opened_or_twice_changes_nothing() {
    let mut rig = Rig::new();
    let (one, two) = (rig.client(), rig.client());
    rig.open(one, "/w/app").unwrap();
    rig.close(two, "/w/app");
    rig.close(two, "/elsewhere");
    assert_eq!(rig.warm, set(&["/w/app"]));
    rig.close(one, "/w/app");
    rig.close(one, "/w/app");
    assert_eq!(rig.warm, set(&[]));
}

#[test]
fn a_root_forgotten_or_pushed_off_the_list_cools_and_is_not_held_again_by_a_new_open() {
    let mut rig = Rig::new();
    let me = rig.client();
    rig.open(me, "/a").unwrap();
    rig.open(me, "/b").unwrap();
    rig.forget(me, "/a").unwrap();
    assert_eq!(rig.warm, set(&["/b"]));
    rig.pin(me, "/b", true).unwrap();
    assert_eq!(rig.warm, set(&["/b"]), "a pin moves nothing warm");
    rig.open(me, "/a").unwrap();
    assert_eq!(rig.warm, set(&["/a", "/b"]), "opened again, held again");
}

#[test]
fn the_home_is_a_project_but_never_kept_warm() {
    let mut rig = Rig::new();
    let home = ProjectRead::Root {
        path: "/home/p".into(),
        repo: true,
        kind: RootKind::Home,
    };
    rig.machine.insert("/home/p".into(), home);
    let me = rig.client();
    let opened = rig.open(me, "/home/p").unwrap();
    assert_eq!(opened["project"]["repo"], true);
    assert_eq!(rig.warm, set(&[]));
    assert_eq!(rig.followed, set(&[]));
}

#[test]
fn a_change_under_a_warm_root_marks_its_listing_stale_one_under_git_alone_does_not() {
    let mut rig = Rig::new();
    let me = rig.client();
    rig.open(me, "/w/app").unwrap();
    rig.listings.clear();
    rig.changed("/w/app", Some(vec!["src".into()]), false);
    rig.changed("/w/app", None, false);
    rig.changed("/w/app", Some(Vec::new()), false);
    rig.changed("/w/other", None, false);
    assert_eq!(rig.listings, [stale("/w/app"), stale("/w/app")]);
}

#[test]
fn a_watch_the_shell_let_go_cools_its_root_and_a_later_open_warms_it_again() {
    let mut rig = Rig::new();
    let me = rig.client();
    rig.open(me, "/w/app").unwrap();
    rig.changed("/w/app", None, true);
    assert_eq!(rig.warm, set(&[]));
    rig.open(me, "/w/app").unwrap();
    assert_eq!(rig.warm, set(&["/w/app"]));
    assert_eq!(rig.followed, set(&["/w/app"]));
    rig.open(me, "/w/app").unwrap();
    assert_eq!(
        rig.warm,
        set(&["/w/app"]),
        "an open of a warm root warms nothing twice"
    );
}

const ROOTS: [&str; 5] = ["/a", "/b", "/c", "/d", "/e"];

/// One step of a run: a client opens, closes, pins, unpins or forgets a root, or goes away.
#[derive(Debug, Clone)]
enum Step {
    Open(usize, usize),
    Close(usize, usize),
    Pin(usize, usize, bool),
    Forget(usize, usize),
    Gone(usize),
}

fn step() -> impl Strategy<Value = Step> {
    let (by, root) = (0..3_usize, 0..ROOTS.len());
    prop_oneof![
        4 => (by.clone(), root.clone()).prop_map(|(by, root)| Step::Open(by, root)),
        2 => (by.clone(), root.clone()).prop_map(|(by, root)| Step::Close(by, root)),
        2 => (by.clone(), root.clone(), any::<bool>()).prop_map(|(by, root, on)| Step::Pin(by, root, on)),
        1 => (by.clone(), root).prop_map(|(by, root)| Step::Forget(by, root)),
        1 => by.prop_map(Step::Gone),
    ]
}

/// The model: the pinned in the order pinned, then the rest by when last opened, the last first;
/// and the roots each client holds.
#[derive(Default)]
struct Model {
    pinned: Vec<&'static str>,
    opened: Vec<&'static str>,
    held: BTreeMap<usize, BTreeSet<&'static str>>,
}

impl Model {
    fn listed(&self, root: &str) -> bool {
        self.opened.contains(&root)
    }

    fn order(&self) -> Vec<(String, bool)> {
        let pinned = self.pinned.iter().map(|root| ((*root).to_owned(), true));
        let rest = self
            .opened
            .iter()
            .filter(|root| !self.pinned.contains(root));
        pinned
            .chain(rest.map(|root| ((*root).to_owned(), false)))
            .collect()
    }

    fn warm(&self) -> BTreeSet<String> {
        let held = self.held.values().flatten();
        held.filter(|root| self.listed(root))
            .map(|root| (*root).to_owned())
            .collect()
    }

    fn take(&mut self, step: &Step) {
        match *step {
            Step::Open(by, root) => {
                let root = ROOTS[root];
                self.opened.retain(|kept| *kept != root);
                self.opened.insert(0, root);
                self.held.entry(by).or_default().insert(root);
            }
            Step::Close(by, root) => {
                self.held.entry(by).or_default().remove(ROOTS[root]);
            }
            Step::Pin(_, root, on) => {
                let root = ROOTS[root];
                if self.listed(root) && on && !self.pinned.contains(&root) {
                    self.pinned.push(root);
                } else if !on {
                    self.pinned.retain(|kept| *kept != root);
                }
            }
            Step::Forget(_, root) => {
                let root = ROOTS[root];
                self.opened.retain(|kept| *kept != root);
                self.pinned.retain(|kept| *kept != root);
                for roots in self.held.values_mut() {
                    roots.remove(root);
                }
            }
            Step::Gone(by) => {
                self.held.remove(&by);
            }
        }
    }
}

fn config() -> Config {
    Config {
        cases: 256,
        rng_seed: RngSeed::Fixed(20_261_209),
        failure_persistence: None,
        ..Config::default()
    }
}

proptest! {
    #![proptest_config(config())]

    /// V1: any run of opens, closes, pins, forgets and clients leaving keeps the list in the
    /// model's order, the store holding the same, and exactly the held, listed roots warm, each
    /// followed by one watch.
    #[test]
    fn the_list_and_the_warm_roots_are_the_models(steps in proptest::collection::vec(step(), 1..60)) {
        let mut rig = Rig::new();
        let mut clients: Vec<ConnId> = (0..3).map(|_| rig.client()).collect();
        let watcher = rig.client();
        let mut model = Model::default();
        for step in &steps {
            match *step {
                Step::Open(by, root) => drop(rig.open(clients[by], ROOTS[root]).unwrap()),
                Step::Close(by, root) => rig.close(clients[by], ROOTS[root]),
                Step::Pin(by, root, on) => {
                    let answer = rig.pin(clients[by], ROOTS[root], on);
                    prop_assert_eq!(answer.is_ok(), model.listed(ROOTS[root]));
                }
                Step::Forget(by, root) => drop(rig.forget(clients[by], ROOTS[root]).unwrap()),
                Step::Gone(by) => {
                    rig.gone(clients[by]);
                    clients[by] = rig.client();
                }
            }
            model.take(step);
            prop_assert_eq!(rig.list(watcher), model.order());
            prop_assert_eq!(rig.kept.len(), model.opened.len());
            prop_assert_eq!(&rig.warm, &model.warm());
            prop_assert_eq!(&rig.followed, &model.warm());
            for conn in &clients {
                rig.drain(*conn);
            }
            rig.drain(watcher);
        }
    }
}
