//! UI message parsing and coordinate translation regressions.

use super::super::input::Seeking;
use super::*;

/// What the page says of the window's glass under what it lifts.
#[path = "glass_tests.rs"]
mod glass;

#[test]
fn a_click_names_a_tab_and_what_to_do_with_it() {
    assert_eq!(click("show t1"), Some(Click::Show(Key(1))));
    assert_eq!(click("close t2"), Some(Click::Close(Key(2))));
}

#[test]
fn anything_else_from_the_strip_is_ignored() {
    for junk in [
        "",
        "show",
        "show x3",
        "show w",
        "show w-1",
        "open w1",
        "show w1 t2",
        "show w99999999999",
    ] {
        assert_eq!(click(junk), None, "{junk:?}");
    }
}

#[test]
fn the_bar_and_the_history_button_say_what_they_are() {
    assert_eq!(click("history"), Some(Click::History));
    assert_eq!(click("visit 2"), Some(Click::Visit(2)));
    assert_eq!(click("drag"), Some(Click::Drag));
    assert_eq!(click("zoom"), Some(Click::Zoom));
    assert_eq!(click("collapse"), Some(Click::Collapse));
    assert_eq!(click("quit"), Some(Click::Quit));
    for junk in [
        "history t1",
        "visit",
        "visit x",
        "visit -1",
        "visit 1 2",
        "History",
    ] {
        assert_eq!(click(junk), None, "{junk:?}");
    }
}

#[test]
fn the_toolbar_buttons_are_clicks() {
    assert_eq!(click("new 812 40"), Some(Click::NewTab(812, 40)));
    let held = Tool::History.bit();
    assert_eq!(click("more 700 40 hs"), Some(Click::More(700, 40, held)));
    // The window is put away by its yellow button and ⌘M: the bar has no button of its own.
    assert_eq!(click("more 700 40 mn"), None);
    assert_eq!(click("more 700 40 fs"), None, "a button it does not hold");
    assert_eq!(click("more 700 40"), None, "nothing held");
    // The Event Center's button folds into "»" after history's, and is in its menu first.
    let both = Tool::Events.bit() | held;
    assert_eq!(click("more 700 40 ev hs"), Some(Click::More(700, 40, both)));
    assert_eq!(
        Tool::ALL,
        [Tool::Chat, Tool::Board, Tool::Events, Tool::History]
    );
    let workspace = Tool::Chat.bit() | Tool::Board.bit();
    assert_eq!(
        click("more 700 40 ch bd"),
        Some(Click::More(700, 40, workspace))
    );
    assert_eq!(Tool::Events.label(), "Event Center");
    assert_eq!(
        click("more 700 40 hs xx"),
        None,
        "a button it does not know"
    );
    assert_eq!(click("new"), None);
    assert_eq!(click("new 812"), None);
}

#[test]
fn the_built_in_browser_s_clicks_are_gone() {
    for gone in [
        "back",
        "forward",
        "reload",
        "outside",
        "comment",
        "send",
        "frame 760 40",
        "typing on",
        "show w1",
    ] {
        assert_eq!(click(gone), None, "{gone:?}");
    }
}

#[test]
fn a_tabs_menu_is_asked_for_by_its_key_and_where() {
    assert_eq!(
        click("menu f3 120 40"),
        Some(Click::Menu(Key(FILE + 3), 120, 40))
    );
    assert_eq!(click("menu t1 0 7"), Some(Click::Menu(Key(1), 0, 7)));
    assert_eq!(click("menu f3 120"), None);
    assert_eq!(click("menu x3 1 2"), None);
}

#[test]
fn the_bar_s_crumbs_open_the_project_s_and_the_tab_s_menus() {
    // The bar's crumbs: the project's and the tab's menus.
    assert_eq!(click("projects 92 34"), Some(Click::Projects(92, 34)));
    assert_eq!(click("tabs 210 34"), Some(Click::Tabs(210, 34)));
    assert_eq!(click("tabs 210"), None);
}

#[test]
fn the_event_center_opens_closes_and_says_which_button_of_which_event() {
    assert_eq!(click("events"), Some(Click::Events));
    // A notice's click opens the list and never shuts it.
    assert_eq!(click("events open"), Some(Click::Listed));
    assert_eq!(click("unmenu"), Some(Click::Unmenu));
    assert_eq!(click("event 7 1"), Some(Click::Event(7, 1)));
    assert_eq!(click("clear"), Some(Click::Clear));
    for said in ["event", "event 7", "event x 1", "event 7 -1"] {
        assert_eq!(click(said), None, "{said}");
    }
    assert_eq!(center("", false), "V([], false)");
    assert_eq!(center(r#"[{"n":1}]"#, true), r#"V([{"n":1}], true)"#);
}

#[test]
fn the_side_says_what_the_strip_says_its_menus_placed_below_the_strip() {
    assert_eq!(click("side"), Some(Click::Side));
    assert_eq!(click("side git"), Some(Click::SideGit));
    assert_eq!(click("side files"), None);
    assert_eq!(click("side-width 260"), Some(Click::SideWidth(260, false)));
    assert_eq!(
        click("side-width 300 done"),
        Some(Click::SideWidth(300, true))
    );
    assert_eq!(click("side-width 300 later"), None);
    assert_eq!(click("side-width -4"), None);
    assert_eq!(
        click("side-width usual done"),
        Some(Click::SideWidth(248, true))
    );
    // The side's points and the view's under the strip, said as the window's.
    assert_eq!(moved("menu t3 40 12", (0.0, 38.0)), "menu t3 40 50");
    assert_eq!(moved("new 200 30", (0.0, 84.4)), "new 200 114");
    assert_eq!(moved("show f2", (0.0, 38.0)), "show f2");
    assert_eq!(moved("menu t3 40 no", (0.0, 38.0)), "menu t3 40 no");
    assert_eq!(moved("frame 100 30", (264.0, 38.0)), "frame 364 68");
    assert_eq!(moved("tabs 10 20", (5.0, 5.0)), "tabs 15 25");
    let drawn = script(
        &[item(Key(FILE + 1), "Docs", "proj")],
        Key(FILE + 1),
        Some(false),
        &none(),
    );
    assert!(drawn.contains(r#""side":false"#), "{drawn}");
}

#[test]
fn every_shortcut_is_a_click_the_strip_knows() {
    // A row of places does its click with the place after it (`key tab 3`).
    for shortcut in crate::browser::shortcuts::every() {
        let does = match shortcut.keys.ends_with("+digit") {
            true => format!("{} 1", shortcut.does),
            false => shortcut.does.to_string(),
        };
        assert!(click(&does).is_some(), "{does}");
    }
    assert_eq!(click("key tab 3"), Some(Click::Key(Keyed::Tab(3))));
    assert_eq!(click("key tab 9"), None);
    assert_eq!(click("key tab last"), Some(Click::Key(Keyed::LastTab)));
    // Find in what is shown takes a step; `find` alone is still the side's Search Sessions.
    for (words, step) in [
        ("key find text", Finding::Open),
        ("key find next", Finding::Next),
        ("key find previous", Finding::Previous),
    ] {
        assert_eq!(click(words), Some(Click::Key(Keyed::FindText(step))));
        assert!(["open", "next", "previous"].contains(&step.word()));
    }
    assert_eq!(click("key find"), Some(Click::Key(Keyed::Find)));
    assert_eq!(click("key find more"), None);
}

#[test]
fn a_dragged_tab_says_where_it_goes() {
    assert_eq!(
        click("move f2 t3"),
        Some(Click::Move(Key(FILE + 2), Some(Key(3))))
    );
    assert_eq!(click("move t3 end"), Some(Click::Move(Key(3), None)));
    // Carried over the pages, it is the carry's (carry.rs), not a click of the window's.
    assert_eq!(click("drop-over f1 400 120"), None);
    assert_eq!(click("drop f1 400 120"), None);
    // A divider says which of the tree's it is.
    for (said, heard) in [
        ("split-move 1 9 done", Some(Click::SplitMove(1, 9, true))),
        ("split-move 0 -12", Some(Click::SplitMove(0, -12, false))),
        ("split-even 2", Some(Click::SplitEven(2))),
        ("split-move -40 done", None),
        ("split-even", None),
    ] {
        assert_eq!(click(said), heard, "{said}");
    }
    assert_eq!(click("move f2"), None);
    // A document carried along its row is placed in it: before another, or last.
    assert_eq!(
        click("place f2 f1"),
        Some(Click::Place(Key(FILE + 2), Some(Key(FILE + 1))))
    );
    assert_eq!(
        click("place f2 end"),
        Some(Click::Place(Key(FILE + 2), None))
    );
    assert_eq!(click("place f2"), None);
    // The side's points are the window's once moved down by the bar.
    assert_eq!(moved("menu f1 400 120", (0.0, 38.0)), "menu f1 400 158");
}

#[test]
fn an_agents_mark_where_no_tab_is_left_asks_for_that_agent() {
    let first = agents::AGENTS[0].id;
    assert_eq!(click(&format!("agent {first}")), Some(Click::Agent(first)));
    // Only an agent the app knows: the page's word is never a command.
    assert_eq!(click("agent rm"), None);
    assert_eq!(click("agent"), None);
}

#[test]
fn the_toolbars_find_row_says_its_step_its_accent_and_its_query() {
    let step = |step, query: &str| {
        Some(Seek::Step {
            step,
            accent: "#0a84ff".into(),
            query: query.into(),
        })
    };
    assert_eq!(
        Seek::parse("find type #0a84ff needle"),
        step(Seeking::Type, "needle")
    );
    // The query is the rest, spaces and all; an empty one is a query too (it lights nothing).
    assert_eq!(
        Seek::parse("find next #0a84ff a needle "),
        step(Seeking::Next, "a needle ")
    );
    assert_eq!(
        Seek::parse("find previous #0a84ff "),
        step(Seeking::Previous, "")
    );
    assert_eq!(Seek::parse("find type #0a84ff"), step(Seeking::Type, ""));
    assert_eq!(Seek::parse("find close"), Some(Seek::Close));
}

#[test]
fn anything_else_is_no_step_of_find() {
    let long = format!("find type #0a84ff {}", "n".repeat(1001));
    for junk in [
        "",
        "find",
        "find open #0a84ff x",
        "find type red x",
        "find type #0a84f x",
        "find type #0a84ffff x",
        "find type #0a84fg x",
        "find close now",
        "find next",
        "key find text",
        long.as_str(),
    ] {
        assert_eq!(Seek::parse(junk), None, "{junk:?}");
    }
    // A step of find is no click of the strip's.
    assert_eq!(click("find type #0a84ff needle"), None);
}
