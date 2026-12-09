//! The switcher's projects: localixd's list in its order, each the window's row of its root,
//! made once and found after; then any other this run knows; and only the projects this run
//! knows while localixd's list is not read; the app's own recent projects carried to localixd
//! once, oldest first, each let go after.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde_json::json;

use super::super::tests::desk;
use crate::projects;
use crate::terminal::daemon::fake::{Fake, answer};
use crate::terminal::daemon::{Client, Starter};

fn roots(paths: &[&str]) -> Vec<PathBuf> {
    paths.iter().map(PathBuf::from).collect()
}

fn paths(desk: &super::Desk) -> Vec<PathBuf> {
    (desk.places_known().into_iter())
        .map(|project| project.path)
        .collect()
}

#[test]
fn the_switcher_lists_localixds_projects_in_its_order_then_this_runs_own() {
    let desk = desk();
    let scratch = std::env::temp_dir().canonicalize().unwrap();
    let mine = desk.project(&scratch).unwrap();
    assert_eq!(
        paths(&desk),
        std::slice::from_ref(&mine.path),
        "none of localixd's read yet"
    );
    desk.kept(roots(&["/w/site", "/w/shop"]));
    let listed = desk.places_known();
    let shown: Vec<PathBuf> = listed.iter().map(|project| project.path.clone()).collect();
    assert_eq!(
        shown,
        [
            PathBuf::from("/w/site"),
            "/w/shop".into(),
            mine.path.clone()
        ]
    );
    assert_eq!(listed[0].name, "site");
    desk.kept(roots(&["/w/shop", "/w/site"]));
    let again = desk.places_known();
    assert_eq!(
        again[0].id, listed[1].id,
        "a root's row is found again, never made twice"
    );
    assert_eq!(again[1].id, listed[0].id);
    desk.kept(roots(&[mine.path.to_str().unwrap()]));
    assert_eq!(
        paths(&desk),
        [mine.path],
        "one known both ways is listed once"
    );
}

/// A serve that answers the settings it keeps in `prefs` and puts each root opened first in
/// `opened`, as localixd does.
fn carrying(
    prefs: &Arc<Mutex<serde_json::Value>>,
    opened: &Arc<Mutex<Vec<String>>>,
) -> crate::terminal::daemon::fake::Script {
    let (prefs, opened) = (Arc::clone(prefs), Arc::clone(opened));
    Arc::new(move |message: &serde_json::Value| {
        let params = &message["params"];
        let result = match message["method"].as_str().unwrap_or_default() {
            "_ai.localix/prefs/get" => json!({ "prefs": *prefs.lock().unwrap() }),
            "_ai.localix/prefs/set" => {
                let mut prefs = prefs.lock().unwrap();
                prefs[params["key"].as_str().unwrap()] = params["value"].clone();
                json!({ "prefs": *prefs })
            }
            "_ai.localix/projects/open" => {
                let path = params["path"].as_str().unwrap().to_owned();
                let mut opened = opened.lock().unwrap();
                opened.retain(|known| *known != path);
                opened.insert(0, path.clone());
                json!({ "project": { "path": path, "name": "x", "pinned": false,
                    "openedAt": "2026-12-09T10:00:00Z", "repo": false } })
            }
            _ => json!({}),
        };
        vec![answer(message, result)]
    })
}

#[test]
fn the_apps_recent_projects_are_carried_to_localixd_once_in_their_order() {
    let desk = desk();
    let (one, two) = (
        crate::testing::Scratch::new(),
        crate::testing::Scratch::new(),
    );
    let older = desk.project(one.path()).unwrap();
    let newer = desk.project(two.path()).unwrap();
    let store = desk.feed.store();
    store.write(|tx| projects::opened(tx, older.id, 1)).unwrap();
    store.write(|tx| projects::opened(tx, newer.id, 2)).unwrap();
    let prefs = Arc::new(Mutex::new(json!({})));
    let opened = Arc::new(Mutex::new(Vec::new()));
    let fake = Fake::new(carrying(&prefs, &opened));
    let never: Starter = Arc::new(|| Err("no localixd to start".into()));
    let client = Client::new(fake.socket.clone(), never);
    desk.carry_recent(&client);
    let shown = |path: &std::path::Path| path.display().to_string();
    assert_eq!(
        *opened.lock().unwrap(),
        [shown(&newer.path), shown(&older.path)]
    );
    assert_eq!(
        prefs.lock().unwrap()["desktop.projects-carried"],
        json!(true)
    );
    assert_eq!(
        fake.sent("_ai.localix/projects/close", 2).len(),
        2,
        "none held, both let go"
    );
    opened.lock().unwrap().clear();
    desk.carry_recent(&client);
    assert!(opened.lock().unwrap().is_empty(), "carried once");
}
