//! The window's search: the strip's messages that open it and show what it picked, and the
//! commands the page is given to offer.

use super::super::input::{Click, Keyed, click};
use crate::browser::strip::page;

#[test]
fn the_search_opens_as_a_menu_and_shows_a_project_by_its_place() {
    assert_eq!(click("search"), Some(Click::Search));
    assert_eq!(Keyed::parse("search"), Some(Keyed::Search));
    assert_eq!(click("project 2"), Some(Click::Project(2)));
    for said in [
        "search now",
        "project",
        "project -1",
        "project x",
        "project 2 3",
    ] {
        assert_eq!(click(said), None, "{said}");
    }
}

#[test]
fn the_page_is_given_the_commands_its_search_offers() {
    let page = page("{}");
    assert!(
        page.contains(r#"{"does":"key search","group":"Tabs","id":"search","title":"Search…"}"#),
        "the search's own command is offered"
    );
    assert!(
        page.contains(r#""id":"new-terminal""#),
        "a command with a key"
    );
    // The one that stands for eight tabs by their place is no command to pick.
    assert!(!page.contains(r#""id":"tab-place""#));
}
