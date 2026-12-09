//! Following a root through localixd against a stand-in `serve`: one watch however many hear
//! it, each change handed to every hearer, "read everything again" when the daemon cannot say
//! what changed or let the watch go, and the watch let go of with the last hearer.

use std::sync::mpsc::{Receiver, sync_channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};

use super::FilesHearer;
use crate::terminal::daemon::fake::{Fake, Script, answer, notify};
use crate::terminal::daemon::{Client, Starter};

fn never() -> Starter {
    Arc::new(|| Err("no localixd to start".into()))
}

/// A serve that answers every call `{}`.
fn answering() -> Script {
    Arc::new(|message: &Value| vec![answer(message, json!({}))])
}

type Heard = (Option<Vec<String>>, bool);

/// A hearer, and what it hears.
fn hearer() -> (FilesHearer, Receiver<Heard>) {
    let (tell, told) = sync_channel(16);
    let tell = Mutex::new(tell);
    let hearer: FilesHearer = Arc::new(move |dirs: Option<&[String]>, git: bool| {
        drop(crate::lock(&tell).send((dirs.map(<[String]>::to_vec), git)));
    });
    (hearer, told)
}

fn next(told: &Receiver<Heard>) -> Heard {
    told.recv_timeout(Duration::from_secs(2))
        .expect("a change heard")
}

fn changed(dirs: &Value, git: bool, dropped: bool) -> Value {
    let mut params = json!({ "root": "/w/shop", "dirs": dirs, "git": git });
    if dropped {
        params["dropped"] = json!(true);
    }
    notify("_ai.localix/files/changed", params)
}

#[test]
fn one_watch_for_two_hearers_each_told_and_let_go_of_with_the_last() {
    let fake = Fake::new(answering());
    let client = Client::new(fake.socket.clone(), never());
    let ((one, one_told), (two, two_told)) = (hearer(), hearer());
    let first = client.watch_files("/w/shop", one).unwrap();
    let second = client.watch_files("/w/shop", two).unwrap();
    assert_eq!(fake.sent("_ai.localix/files/watch", 2).len(), 1);

    fake.push(&changed(&json!(["src", ""]), false, false));
    let src = (Some(vec!["src".to_owned(), String::new()]), false);
    assert_eq!((next(&one_told), next(&two_told)), (src.clone(), src));
    // A notice of nothing wakes no hearer; the repository's own names no folder.
    fake.push(&changed(&json!([]), false, false));
    fake.push(&changed(&json!([]), true, false));
    let git = (Some(vec![]), true);
    assert_eq!((next(&one_told), next(&two_told)), (git.clone(), git));
    fake.push(&changed(&Value::Null, false, false));
    assert_eq!(
        (next(&one_told), next(&two_told)),
        ((None, false), (None, false))
    );
    fake.push(&changed(&json!(["src"]), false, true));
    assert_eq!(
        (next(&one_told), next(&two_told)),
        ((None, false), (None, false))
    );

    drop(first);
    assert!(fake.sent("_ai.localix/files/unwatch", 1).is_empty());
    drop(second);
    let unwatched = fake.sent("_ai.localix/files/unwatch", 1);
    assert_eq!(unwatched[0]["params"], json!({ "root": "/w/shop" }));
    drop(fake);
}

#[test]
fn a_root_localixd_will_not_watch_is_refused_and_not_kept() {
    let refusing: Script = Arc::new(|message: &Value| {
        if message["method"] != "_ai.localix/files/watch" {
            return vec![answer(message, json!({}))];
        }
        vec![json!({ "jsonrpc": "2.0", "id": message["id"],
            "error": { "code": -32003, "message": "not allowed" } })]
    });
    let fake = Fake::new(refusing);
    let client = Client::new(fake.socket.clone(), never());
    let (one, _told) = hearer();
    assert!(client.watch_files("/w/shop", one).is_err());
    assert!(!client.files_followed());
    drop(fake);
}
