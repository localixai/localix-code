//! Tests of `strip`.

#[path = "strip/docs_tests.rs"]
mod documents;
#[path = "strip/input_tests.rs"]
mod input;
#[path = "strip/kinds_tests.rs"]
mod kinds;
#[path = "strip/marks_tests.rs"]
mod marks;
#[path = "strip/naming_tests.rs"]
mod naming;
#[path = "strip/pictures_tests.rs"]
mod pictures;
#[path = "strip/page_tests.rs"]
mod policy;

use super::*;

#[test]
fn the_tabs_reach_the_page_as_data() {
    let items = [
        Item {
            key: Key(FILE + 1),
            title: "</script><img src=x onerror=alert(1)>".into(),
            detail: "/work/\"><b>".into(),
            group: "proj".into(),
            agent: None,
            marks: Marks::default(),
            of: None,
            work: None,
            named: None,
        },
        Item {
            key: Key(2),
            title: "session 2 · python3".into(),
            detail: String::new(),
            group: "proj".into(),
            agent: None,
            marks: Marks::default(),
            of: None,
            work: None,
            named: None,
        },
    ];
    let script = script(&items, Key(2), None, &none());
    assert!(
        script.starts_with("S(") && script.ends_with(')'),
        "{script}"
    );
    let json = script
        .strip_prefix("S(")
        .and_then(|s| s.strip_suffix(')'))
        .unwrap();
    let data: serde_json::Value = serde_json::from_str(json).unwrap();
    assert_eq!(data["shown"], "t2");
    assert_eq!(data["tabs"][0]["key"], "f1");
    assert_eq!(data["tabs"][0]["kind"], "file");
    assert_eq!(
        data["tabs"][0]["title"],
        "</script><img src=x onerror=alert(1)>"
    );
    assert_eq!(data["tabs"][1]["kind"], "term");
    // What each tab holds beside its title, as data too.
    assert_eq!(data["tabs"][0]["detail"], "/work/\"><b>");
    // The page sets titles as text, never as markup.
    assert!(PAGE.contains("textContent") && !PAGE.contains("innerHTML"));
}

#[test]
fn an_empty_title_reads_as_what_the_tab_is() {
    let items = [Item {
        key: Key(FILE + 1),
        title: String::new(),
        detail: String::new(),
        group: String::new(),
        agent: None,
        marks: Marks::default(),
        of: None,
        work: None,
        named: None,
    }];
    let script = script(&items, Key(FILE + 1), None, &none());
    assert!(script.contains("\"title\":\"File\""), "{script}");
}

fn item(key: Key, title: &str, group: &str) -> Item {
    Item {
        key,
        title: title.into(),
        detail: String::new(),
        group: group.into(),
        agent: None,
        marks: Marks::default(),
        of: None,
        work: None,
        named: None,
    }
}

#[test]
fn one_project_draws_as_it_always_has() {
    let items = [
        item(Key(FILE + 1), "Docs", "proj"),
        item(Key(2), "make", "proj"),
    ];
    assert_eq!(
        script(&items, Key(FILE + 1), None, &none()),
        r#"S({"places":[],"project":"","shown":"f1","side":null,"tabs":[{"detail":"","group":"proj","key":"f1","kind":"file","picture":"file","title":"Docs"},{"detail":"","group":"proj","key":"t2","kind":"term","title":"make"}]})"#
    );
}

#[test]
fn each_tab_says_its_project_and_the_switcher_names_the_one_shown() {
    let items = [
        item(Key(FILE + 1), "Docs", "1"),
        item(Key(2), "make", "2"),
        item(Key(FILE + 3), "Issues", "1"),
    ];
    let (shop, blog) = (
        crate::browser::Place {
            key: "1".into(),
            name: "<b>shop</b>".into(),
            folder: "/work/shop".into(),
        },
        crate::browser::Place {
            key: "2".into(),
            name: "blog".into(),
            folder: "/work/blog".into(),
        },
    );
    let projects = Projects {
        shown: "1",
        places: vec![(&shop, false), (&blog, true)],
    };
    let script = script(&items, Key(FILE + 1), None, &projects);
    let json = script
        .strip_prefix("S(")
        .and_then(|s| s.strip_suffix(')'))
        .unwrap();
    let data: serde_json::Value = serde_json::from_str(json).unwrap();
    let groups: Vec<&str> = (data["tabs"].as_array().unwrap().iter())
        .map(|tab| tab["group"].as_str().unwrap())
        .collect();
    assert_eq!(groups, ["1", "2", "1"]);
    assert_eq!(data["project"], "1");
    assert_eq!(
        data["places"],
        serde_json::json!([
            {"key": "1", "name": "<b>shop</b>", "marked": false, "folder": "/work/shop"},
            {"key": "2", "name": "blog", "marked": true, "folder": "/work/blog"},
        ])
    );
    // A crumb's name is set as text.
    assert!(PAGE.contains("name.textContent = parts.name;"));
}

#[test]
fn the_history_menu_reaches_the_page_as_data() {
    let row = |at, key: Option<Key>, kind, state| Row {
        at,
        key,
        kind,
        title: "\"</script><b>x</b>".into(),
        detail: "~/shop".into(),
        state,
        group: "proj".into(),
    };
    let rows = [
        row(7, Some(Key(2)), "term", State::Hidden),
        row(3, None, "board", State::Closed),
    ];
    let open = menu(Some(&rows));
    let json = open
        .strip_prefix("M(")
        .and_then(|s| s.strip_suffix(')'))
        .unwrap();
    let data: serde_json::Value = serde_json::from_str(json).unwrap();
    assert_eq!(data[0]["at"], 7);
    assert_eq!(data[0]["key"], "t2");
    assert_eq!(data[0]["kind"], "term");
    assert_eq!(data[0]["state"], "hidden");
    assert_eq!(data[0]["title"], "\"</script><b>x</b>");
    assert_eq!(data[1]["kind"], "board");
    assert_eq!(data[1]["key"], serde_json::Value::Null);
    assert_eq!(data[1]["state"], "closed");
    assert_eq!(data[1]["detail"], "~/shop");
    assert_eq!(menu(None), "M(null)");
}

#[test]
fn the_bar_holds_the_projects_and_the_crumbs_and_no_browser_toolbar() {
    let at = |id: &str| PAGE.find(&format!("id=\"{id}\"")).unwrap();
    // The bar (beside the window's buttons): the crumbs, then the window's buttons; nothing
    // else. The tabs' row under it. Pages open in Chrome: no address field, no back or forward.
    assert!(at("bar") < at("cr") && at("cr") < at("end") && at("end") < at("tabs"));
    assert!(!PAGE.contains("id=\"logo\"") && !PAGE.contains("id=\"pt\""));
    for gone in ["browse", "addr", "url", "bk", "fw", "rl", "fs", "cm", "sug"] {
        assert!(
            !PAGE.contains(&format!("id=\"{gone}\"")),
            "the strip still draws #{gone}"
        );
    }
    assert!(PAGE.contains("html[data-glass] #bar{padding-left:78px}"));
}

#[test]
fn the_sides_first_rows_have_no_line_under_them() {
    // The sessions' search, the project's folder and the branch sit on the side's ground with no
    // hairline: only the side's tabs are closed by one.
    assert!(PAGE.contains("side-band"));
    assert!(
        !PAGE.contains("side-band pane-seam"),
        "a side band draws a line"
    );
}

#[test]
fn the_strip_keeps_the_windows_own_colours_over_every_tab() {
    // Its text takes the shared ink of every app page (frame.css), never a tab's colours.
    assert!(!PAGE.contains("data-tint") && !PAGE.contains("--ink:"));
}

#[test]
fn the_rail_keeps_a_working_ring_as_small_as_the_side_does() {
    // Shut, the side sizes every glyph of a tile 16 points; the ring on a tile's corner is a
    // glyph too, and must stay 8 points there, or it grows past the rail's edge.
    let (_, rail) = PAGE
        .split_once("@media (max-width:120px)")
        .expect("the rail's rules");
    let (rail, _) = rail
        .split_once("\n}\n")
        .expect("the end of the rail's rules");
    assert!(
        rail.contains(".ic .ring svg{width:8px;height:8px}"),
        "the rail's 16 point glyphs reach the working ring"
    );
}

#[test]
fn a_board_is_a_panel_past_the_terminals_named_b() {
    let board = Key::parse("b3").unwrap();
    assert_eq!(board, Key(BOARD + 3));
    assert_eq!((board.name().as_str(), board.kind()), ("b3", "board"));
    assert_eq!(Key(2).kind(), "term");
    assert_eq!(Key::parse("b0"), None);
    assert_eq!(Key::parse(&format!("t{}", BOARD + 1)), None);
    let items = [item(Key(BOARD + 1), "", "proj")];
    assert!(
        script(&items, Key(BOARD + 1), None, &none()).contains(r#""kind":"board","title":"Board""#)
    );
}

#[test]
fn a_terminal_running_an_agent_carries_its_mark_and_what_it_does() {
    let items = [Item {
        key: Key(3),
        title: "session 3 · claude --resume".into(),
        detail: "Fix the cart button".into(),
        group: "proj".into(),
        agent: None,
        marks: Marks::default(),
        of: None,
        work: None,
        named: None,
    }];
    let script = script(&items, Key(3), Some(true), &none());
    let data: serde_json::Value = serde_json::from_str(
        script
            .strip_prefix("S(")
            .unwrap()
            .strip_suffix(')')
            .unwrap(),
    )
    .unwrap();
    let tab = &data["tabs"][0];
    assert_eq!(tab["agent"], "claude");
    assert_eq!(tab["name"], "Claude Code");
    assert_eq!(tab["detail"], "Fix the cart button");
}

#[test]
fn no_two_functions_of_the_strip_share_a_name() {
    // A second `function mark` is hoisted over the first, and the side drew "undefined".
    let mut names: Vec<&str> = (PAGE.split("function ").skip(1))
        .filter_map(|rest| rest.split('(').next())
        .filter(|name| !name.is_empty() && name.chars().all(|c| c.is_alphanumeric() || c == '_'))
        .collect();
    names.sort_unstable();
    let before = names.len();
    names.dedup();
    assert_eq!(names.len(), before, "a function name is declared twice");
}

/// No project known: the window's first moments.
fn none() -> Projects<'static> {
    Projects {
        shown: "",
        places: vec![],
    }
}

#[test]
fn the_page_is_told_the_agents_installed_as_data() {
    let told = starts(r#"[{"at":0,"id":"claude","name":"Claude Code"}]"#);
    assert_eq!(told, r#"AG([{"at":0,"id":"claude","name":"Claude Code"}])"#);
    // What is not a list of agents is none of them, never script.
    assert_eq!(starts("alert(1)"), "AG([])");
}

/// A tab's glyph and its close mark are line icons: without the rule that strokes them, every
/// path fills in black, and the tabs and the session list show dark blots for icons.
#[test]
fn a_tabs_line_glyph_is_stroked_never_filled() {
    let rule = ".i>svg,.x svg{display:block;fill:none;stroke:currentColor;";
    assert!(PAGE.contains(rule), "the strip strokes its tabs' glyphs");
    assert!(PAGE.contains(".i.pic svg{width:14px;height:14px;fill:initial;stroke:none}"));
}
