//! Tests of `listed`: a listing whole, then only what changed since the version given back.

use super::*;

fn entry(section: &'static str, key: &str, what: &str) -> Entry {
    Entry {
        section,
        key: key.into(),
        line: format!("{key}: {what}"),
    }
}

const HERE: &str = "This session:";
const AWAY: &str = "Yours elsewhere:";

#[test]
fn the_first_listing_is_whole_under_its_sections_with_its_version() {
    let mut seen = Listings::default();
    let said = seen.answer(
        "c1",
        vec![entry(HERE, "c1", "chat"), entry(AWAY, "t1", "npm run dev")],
        None,
        "nothing",
    );
    assert_eq!(
        said,
        "This session:\nc1: chat\nYours elsewhere:\nt1: npm run dev\nVersion 1."
    );
}

#[test]
fn given_its_version_back_a_caller_reads_only_what_changed_and_what_closed() {
    let mut seen = Listings::default();
    let first = vec![
        entry(HERE, "c1", "chat"),
        entry(HERE, "w1", "Shop"),
        entry(AWAY, "t1", "dev"),
    ];
    seen.answer("c1", first.clone(), None, "");
    let same = seen.answer("c1", first, Some(1), "");
    assert_eq!(same, "Nothing changed since version 1.");
    let next = vec![
        entry(HERE, "c1", "chat"),
        entry(HERE, "w1", "Cart"),
        entry(HERE, "t2", "test"),
    ];
    let said = seen.answer("c1", next, Some(1), "");
    assert_eq!(
        said,
        "Since version 1, now 2:\nThis session:\nw1: Cart\nt2: test\nClosed: t1"
    );
}

#[test]
fn a_version_not_the_last_one_read_or_none_gives_the_whole_listing() {
    let mut seen = Listings::default();
    seen.answer("c1", vec![entry("", "t1", "a")], None, "");
    seen.answer("c1", vec![entry("", "t1", "b")], None, "");
    let said = seen.answer("c1", vec![entry("", "t1", "c")], Some(1), "");
    assert_eq!(said, "t1: c\nVersion 3.");
}

#[test]
fn callers_are_apart_and_one_forgotten_starts_again() {
    let mut seen = Listings::default();
    seen.answer("c1", vec![entry("", "t1", "a")], None, "");
    assert_eq!(
        seen.answer("c2", vec![], None, "Nothing."),
        "Nothing.\nVersion 1."
    );
    seen.forget("c1");
    assert_eq!(
        seen.answer("c1", vec![entry("", "t1", "a")], Some(1), ""),
        "t1: a\nVersion 1."
    );
}
