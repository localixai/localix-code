//! Tests of what the page reads of the keeper: the shape of what it tells and of what an update
//! came to, as the page's code takes them.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::path::PathBuf;

use serde_json::{json, to_value};

use super::*;
use crate::platform::macos::keeper::Found;
use crate::platform::macos::keeper::version::Version;

#[test]
fn what_is_told_reads_as_the_page_takes_it() {
    let home = PathBuf::from("/Users/someone");
    let told = Told {
        used: Some(Found {
            program: home.join(".localixd/bin/localixd"),
            version: Some(Version(0, 8, 0)),
            from: Origin::Kept,
        }),
        failed: None,
        installing: Some(Version(0, 8, 1)),
        looking: false,
    };
    assert_eq!(
        to_value(told_shown(&told, Some(&home))).unwrap(),
        json!({
            "used": {
                "program": "/Users/someone/.localixd/bin/localixd",
                "shown": "~/.localixd/bin/localixd",
                "version": "0.8.0",
                "from": "kept up to date by Localix Code",
                "kept": true,
            },
            "installing": "0.8.1",
            "failed": null,
            "looking": false,
        })
    );
    // A copy of the person's own, outside the home, with no version: its whole path, not kept.
    let own = Told {
        used: Some(Found {
            program: PathBuf::from("/opt/bin/localixd"),
            version: None,
            from: Origin::Path,
        }),
        failed: Some("why".into()),
        installing: None,
        looking: true,
    };
    let said = to_value(told_shown(&own, Some(&home))).unwrap();
    assert_eq!(said["used"]["shown"], "/opt/bin/localixd");
    assert_eq!(said["used"]["version"], json!(null));
    assert_eq!(said["used"]["kept"], false);
    assert_eq!(said["used"]["from"], "from your PATH");
    assert_eq!(
        (said["failed"].clone(), said["looking"].clone()),
        (json!("why"), json!(true))
    );
    assert_eq!(
        to_value(told_shown(&Told::default(), None)).unwrap()["used"],
        json!(null)
    );
}

#[test]
fn what_an_update_came_to_is_one_key() {
    let shown = |updated: Updated| to_value(updated_shown(&updated)).unwrap();
    assert_eq!(
        shown(Updated::Installed(Version(0, 8, 1))),
        json!({ "installed": "0.8.1" })
    );
    assert_eq!(
        shown(Updated::Newest(Version(0, 8, 0))),
        json!({ "newest": "0.8.0" })
    );
    assert_eq!(
        shown(Updated::Failed("why".into())),
        json!({ "failed": "why" })
    );
    assert_eq!(shown(Updated::NotKept), json!({ "notKept": true }));
}
