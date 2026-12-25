//! What a page shows, kept from what its view says: a failure said until the next load starts,
//! and a load of its own at each navigation committed.

use super::Seen;
use crate::pages::state::{Facts, Unloaded};

fn facts(url: &str, loading: bool) -> Facts {
    Facts {
        url: url.to_owned(),
        title: "T".to_owned(),
        loading,
        back: true,
        forward: false,
    }
}

#[test]
fn a_page_before_its_first_load_has_no_epoch() {
    let seen = Seen::default();
    let state = seen.state();
    assert_eq!(state.epoch, None);
    assert_eq!(state.failed, None);
    assert_eq!(seen.epoch(), None);
}

#[test]
fn each_navigation_committed_is_a_load_of_its_own() {
    let mut seen = Seen::default();
    seen.committed();
    let first = seen.epoch();
    seen.committed();
    let second = seen.epoch();
    assert!(first.is_some());
    assert_ne!(first, second);
    assert_eq!(seen.state().epoch, second);
}

#[test]
fn a_failure_is_said_until_the_next_load_starts() {
    let mut seen = Seen::default();
    seen.failed(Unloaded::Download("a.zip".to_owned()));
    seen.changed(facts("https://a.test/", false));
    let said = seen.state();
    assert_eq!(said.url, "https://a.test/");
    assert!(said.back);
    assert!(
        said.failed.is_some(),
        "kept across what the view says meanwhile"
    );
    seen.committed();
    assert!(
        seen.state().failed.is_some(),
        "a commit alone does not clear it"
    );
    seen.started();
    assert_eq!(seen.state().failed, None);
}

#[test]
fn a_load_tried_again_after_a_failure_has_nothing_to_show_until_it_commits() {
    let mut seen = Seen::default();
    seen.started();
    seen.failed(Unloaded::Download("a.zip".to_owned()));
    // Android's error page commits as a page does.
    seen.committed();
    seen.started();
    assert_eq!(seen.state().epoch, None, "the error page is never shown");
    seen.committed();
    assert!(seen.state().epoch.is_some());
    seen.started();
    assert!(
        seen.state().epoch.is_some(),
        "a page that came stays while the next is on its way"
    );
}

#[test]
fn an_address_not_loaded_is_shown_with_why() {
    let mut seen = Seen::default();
    seen.changed(facts("https://a.test/", true));
    seen.unloaded("file:///etc/hosts", Unloaded::NotWeb);
    let said = seen.state();
    assert_eq!(said.url, "file:///etc/hosts");
    assert!(!said.loading);
    assert_eq!(
        said.failed.as_deref(),
        Some("Pages here open only web addresses (http and https).")
    );
}

#[test]
fn a_load_that_did_not_come_is_loading_no_more() {
    let mut seen = Seen::default();
    seen.changed(facts("https://a.test/", true));
    seen.failed(Unloaded::Download("a.zip".to_owned()));
    assert!(!seen.state().loading);
}

#[test]
fn a_file_is_why_no_page_came_and_leaves_one_that_did() {
    let mut fresh = Seen::default();
    fresh.changed(facts("https://a.test/app.apk", true));
    assert!(!fresh.file("https://a.test/app.apk", "app.apk"));
    let said = fresh.state();
    assert_eq!(said.file.as_deref(), Some("app.apk"));
    assert!(said.failed.is_some());
    assert!(!said.loading);

    let mut shown = Seen::default();
    shown.committed();
    shown.changed(facts("https://a.test/", true));
    assert!(shown.file("https://a.test/app.apk", "app.apk"));
    let kept = shown.state();
    assert_eq!((kept.failed, kept.file), (None, None));
    assert_eq!(kept.url, "https://a.test/");
    assert!(!kept.loading);
}

#[test]
fn a_load_that_failed_is_shown_at_its_own_address_while_the_view_keeps_the_one_before() {
    let mut seen = Seen::default();
    seen.committed();
    seen.changed(facts("https://a.test/", false));
    let gone = Some("https://gone.test/".to_owned());
    seen.failed_at(gone, Unloaded::NotWeb);
    seen.changed(facts("https://a.test/", false));
    assert_eq!(seen.state().url, "https://gone.test/");
    assert!(seen.state().back, "to the page the view still holds");
    assert!(seen.returns());
    assert!(!seen.returns(), "then Back is the view's own");
    assert_eq!(seen.state().failed, None);
    assert_eq!(seen.state().url, "https://a.test/");
}

#[test]
fn a_page_keeps_its_title_until_another_load_takes_its_place() {
    let untitled = Facts {
        title: String::new(),
        ..facts("https://a.test/", false)
    };
    let mut seen = Seen::default();
    seen.committed();
    seen.changed(facts("https://a.test/", false));
    seen.changed(untitled.clone());
    assert_eq!(seen.state().title, "T");
    seen.committed();
    seen.changed(untitled);
    assert_eq!(seen.state().title, "");
}

#[test]
fn a_page_keeps_its_address_until_another_sites_load_takes_its_place() {
    let mut seen = Seen::default();
    seen.changed(facts("https://a.test/", true));
    assert_eq!(seen.state().url, "https://a.test/", "its first load");
    seen.committed();
    seen.changed(facts("https://a.test/", false));
    // The view tells the address of a load under way before it says one started.
    seen.changed(facts("https://bank.test/", true));
    assert_eq!(seen.state().url, "https://a.test/");
    assert!(seen.state().loading, "the rest is told as it is");
    seen.started();
    seen.changed(facts("https://bank.test/", true));
    assert_eq!(seen.state().url, "https://a.test/");
    seen.changed(facts("https://a.test:8443/", true));
    assert_eq!(
        seen.state().url,
        "https://a.test/",
        "a port is another site"
    );
    seen.committed();
    seen.changed(facts("https://bank.test/", true));
    assert_eq!(seen.state().url, "https://bank.test/");
}

#[test]
fn a_page_moving_within_its_site_or_at_rest_is_told_at_its_address() {
    let mut seen = Seen::default();
    seen.committed();
    seen.changed(facts("https://a.test/", true));
    seen.changed(facts("https://a.test/next", true));
    assert_eq!(seen.state().url, "https://a.test/next");
    seen.changed(facts("https://b.test/", false));
    assert_eq!(seen.state().url, "https://b.test/");
}

#[test]
fn a_page_with_no_site_of_its_own_keeps_its_address_too() {
    let mut seen = Seen::default();
    seen.committed();
    seen.changed(facts("about:blank", false));
    seen.changed(facts("https://bank.test/", true));
    assert_eq!(seen.state().url, "about:blank");
}

#[test]
fn a_load_that_fails_on_the_way_is_said_at_its_own_address() {
    let mut seen = Seen::default();
    seen.committed();
    seen.changed(facts("https://a.test/", false));
    seen.started();
    seen.changed(facts("https://gone.test/", true));
    seen.failed_at(Some("https://gone.test/".to_owned()), Unloaded::NotWeb);
    seen.changed(facts("https://a.test/", false));
    assert_eq!(seen.state().url, "https://gone.test/");
    assert!(seen.returns());
    assert_eq!(seen.state().url, "https://a.test/");
}
