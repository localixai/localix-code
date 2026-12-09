//! The person's projects against a stand-in `serve` that keeps them as localixd does: the list
//! read and another client's change heard, the folder the window shows held (the one before let
//! go first, the same one asked twice opened once), and, once a restarted daemon is reached, the
//! folder held again and the list read again; a folder opened answered with the root localixd
//! finds for it, and that root let go.

use std::sync::mpsc::{Receiver, sync_channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};

use super::super::fake::{Fake, Script, answer, notify};
use super::super::wire::{PROJECTS_CHANGED, PROJECTS_CLOSE, PROJECTS_LIST, PROJECTS_OPEN};
use super::ProjectsHearer;
use crate::terminal::daemon::{Client, Starter};

fn never() -> Starter {
    Arc::new(|| Err("no localixd to start".into()))
}

/// A project as the wire says it.
fn project(path: &str) -> Value {
    let name = path.rsplit('/').next().unwrap_or(path);
    json!({ "path": path, "name": name, "pinned": false,
        "openedAt": "2026-12-09T10:00:00Z", "repo": true })
}

/// A serve keeping the roots in `kept`, the last opened first, as localixd keeps projects: an
/// open answers the project and tells the list to every client, a close answers nothing more.
fn keeping(kept: &Arc<Mutex<Vec<String>>>) -> Script {
    let kept = Arc::clone(kept);
    Arc::new(move |message: &Value| {
        let mut kept = kept.lock().unwrap();
        let list = |kept: &[String]| kept.iter().map(|path| project(path)).collect::<Vec<_>>();
        match message["method"].as_str() {
            Some(PROJECTS_LIST) => vec![answer(message, json!({ "projects": list(&kept) }))],
            Some(PROJECTS_OPEN) => {
                let path = message["params"]["path"]
                    .as_str()
                    .unwrap_or_default()
                    .to_owned();
                kept.retain(|known| *known != path);
                kept.insert(0, path.clone());
                vec![
                    answer(message, json!({ "project": project(&path) })),
                    notify(PROJECTS_CHANGED, json!({ "projects": list(&kept) })),
                ]
            }
            Some(PROJECTS_CLOSE) => vec![answer(message, json!({}))],
            _ => vec![json!({ "jsonrpc": "2.0", "id": message["id"],
                "error": { "code": -32601, "message": "no such method" } })],
        }
    })
}

/// A hearer that hands on the roots it heard.
fn hearer() -> (ProjectsHearer, Receiver<Vec<String>>) {
    let (to, heard) = sync_channel(16);
    let to = Mutex::new(to);
    let hearer: ProjectsHearer = Arc::new(move |projects| {
        let roots = projects
            .iter()
            .map(|project| project.path.clone())
            .collect();
        let _ = to.lock().unwrap().send(roots);
    });
    (hearer, heard)
}

fn next(heard: &Receiver<Vec<String>>) -> Option<Vec<String>> {
    heard.recv_timeout(Duration::from_secs(2)).ok()
}

fn roots(paths: &[&str]) -> Vec<String> {
    paths.iter().map(|path| (*path).to_owned()).collect()
}

#[test]
fn the_list_is_read_and_another_clients_change_is_heard() {
    let kept = Arc::new(Mutex::new(roots(&["/w/shop"])));
    let fake = Fake::new(keeping(&kept));
    let client = Client::new(fake.socket.clone(), never());
    let (hearer, heard) = hearer();
    let read = client.hear_projects(hearer).unwrap();
    assert_eq!(
        read.iter().map(|p| p.path.as_str()).collect::<Vec<_>>(),
        ["/w/shop"]
    );
    let changed = json!({ "projects": [project("/w/site"), project("/w/shop")] });
    fake.push(&notify(PROJECTS_CHANGED, changed));
    assert_eq!(next(&heard), Some(roots(&["/w/site", "/w/shop"])));
}

#[test]
fn the_folder_shown_is_held_and_the_one_before_let_go_first() {
    let kept = Arc::new(Mutex::new(Vec::new()));
    let fake = Fake::new(keeping(&kept));
    let client = Client::new(fake.socket.clone(), never());
    client.hold_project("/w/shop");
    client.hold_project("/w/shop");
    client.hold_project("/w/site");
    let opened = fake.sent(PROJECTS_OPEN, 2);
    assert_eq!(opened[0]["params"], json!({ "path": "/w/shop" }));
    assert_eq!(
        opened[1]["params"],
        json!({ "path": "/w/site" }),
        "the same one is opened once"
    );
    let closed = fake.sent(PROJECTS_CLOSE, 1);
    assert_eq!(closed[0]["params"], json!({ "path": "/w/shop" }));
    assert!(
        closed[0]["id"].as_u64() < opened[1]["id"].as_u64(),
        "let go before the next"
    );
    assert_eq!(*kept.lock().unwrap(), roots(&["/w/site", "/w/shop"]));
}

#[test]
fn after_the_daemon_restarts_the_folder_is_held_again_and_the_list_read_again() {
    let kept = Arc::new(Mutex::new(Vec::new()));
    let fake = Arc::new(Fake::new(keeping(&kept)));
    // The starter is the daemon started again, another client's project kept while it was away.
    let (again, kept_again) = (Arc::clone(&fake), Arc::clone(&kept));
    let start: Starter = Arc::new(move || {
        kept_again.lock().unwrap().push("/w/notes".to_owned());
        again.listen(keeping(&kept_again));
        Ok(())
    });
    let client = Client::new(fake.socket.clone(), start);
    let (hearer, heard) = hearer();
    assert!(client.hear_projects(hearer).is_ok());
    client.hold_project("/w/shop");
    assert_eq!(next(&heard), Some(roots(&["/w/shop"])), "its own open told");
    fake.stop();
    let opened = fake.sent(PROJECTS_OPEN, 2);
    assert_eq!(
        opened[1]["params"],
        json!({ "path": "/w/shop" }),
        "held again"
    );
    let mut last = None;
    while let Some(heard) = next(&heard) {
        last = Some(heard);
    }
    assert_eq!(last, Some(roots(&["/w/shop", "/w/notes"])));
    assert_eq!(fake.sent(PROJECTS_LIST, 2).len(), 2);
}

/// A serve that finds each folder's root as localixd does here: the folder `/w/shop` holds a
/// repository, so a folder inside it is `/w/shop`'s.
fn rooting() -> Script {
    Arc::new(|message: &Value| {
        let path = message["params"]["path"].as_str().unwrap_or_default();
        let root = if path.starts_with("/w/shop") {
            "/w/shop"
        } else {
            path
        };
        match message["method"].as_str() {
            Some(PROJECTS_OPEN) => vec![answer(message, json!({ "project": project(root) }))],
            _ => vec![answer(message, json!({}))],
        }
    })
}

#[test]
fn a_folder_opened_is_its_project_as_localixd_finds_it_and_that_root_let_go() {
    let fake = Fake::new(rooting());
    let client = Client::new(fake.socket.clone(), never());
    assert_eq!(
        client.remember_project("/w/shop/src/cart").unwrap(),
        "/w/shop"
    );
    let closed = fake.sent(PROJECTS_CLOSE, 1);
    assert_eq!(
        closed[0]["params"]["path"], "/w/shop",
        "the root is let go, not the folder"
    );
    assert_eq!(client.remember_project("/w/notes").unwrap(), "/w/notes");
}
