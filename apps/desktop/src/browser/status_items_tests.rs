//! Tests of the status bar's own items: localixd as it is installed, kept and failing, and how
//! the bar is told them.

use super::*;
use crate::update::{DaemonTold, Found, Origin, Version};

fn told(used: Option<Version>, failed: Option<&str>, installing: Option<Version>) -> DaemonTold {
    DaemonTold {
        used: used.map(|version| Found {
            program: "/somewhere/localixd".into(),
            version: Some(version),
            from: Origin::Kept,
        }),
        failed: failed.map(String::from),
        installing,
    }
}

#[test]
fn localixd_says_its_version_and_where_it_is_from_and_leads_to_the_chats_panel() {
    let item = localixd(&told(Some(Version(0, 4, 0)), None, None)).unwrap();
    assert_eq!(
        (
            item.id,
            item.glyph,
            item.words.as_str(),
            item.tone,
            item.does
        ),
        (
            "localixd",
            "daemon",
            "localixd 0.4.0",
            Tone::Quiet,
            "key localixd"
        )
    );
    assert_eq!(
        item.said,
        "localixd 0.4.0, kept up to date by Localix Code: Manage localixd"
    );
}

#[test]
fn localixd_installing_is_at_work_and_a_failed_update_waits_on_the_person() {
    let busy = localixd(&told(Some(Version(0, 4, 0)), None, Some(Version(0, 5, 0)))).unwrap();
    assert_eq!(
        (busy.words.as_str(), busy.tone),
        ("Installing localixd 0.5.0\u{2026}", Tone::Busy)
    );
    // The install and the failure are the window's, which Settings shows.
    assert_eq!(busy.does, "key settings localixd");
    let failed = localixd(&told(Some(Version(0, 4, 0)), Some("no network"), None)).unwrap();
    assert_eq!(
        (failed.words.as_str(), failed.tone, failed.said.as_str()),
        ("localixd 0.4.0", Tone::Warn, "no network: open Settings")
    );
    assert_eq!(failed.does, "key settings localixd");
}

#[test]
fn localixd_not_looked_for_yet_has_no_item() {
    // No chat has started it and Settings has not looked: the app starts no program to say.
    assert_eq!(localixd(&told(None, None, None)), None);
}

#[test]
fn the_bar_is_told_its_items_as_one_list() {
    let item = localixd(&told(Some(Version(0, 4, 0)), None, None)).unwrap();
    assert_eq!(
        script(&[item]),
        r#"ST([{"id":"localixd","glyph":"daemon","words":"localixd 0.4.0","said":"localixd 0.4.0, kept up to date by Localix Code: Manage localixd","tone":"quiet","does":"key localixd"}])"#
    );
    assert_eq!(script(&[]), "ST([])");
}
