//! The strip's page as it is built: its one script run by its hash, the agents' marks in it as
//! data, its empty places, its bars as tall as the window lays them out, the status bar; and
//! the side's width held as the layout holds it.

use super::*;

#[test]
fn the_assembled_page_contains_its_resize_helper_and_no_external_script() {
    let page = page("{}");
    assert!(page.contains("function resizeHandle("));
    assert!(!page.contains("/*RESIZE_HANDLES*/"));
    assert!(!page.contains("<script src="));
}

#[test]
fn the_status_bar_holds_the_cup_beside_settings_and_it_asks_for_the_tip_page() {
    let page = page("{}");
    let (_, foot) = page.split_once("id=\"status\"").expect("the status bar");
    let (foot, _) = foot.split_once("</div>").expect("its first side ends");
    // The same quiet icon button as Settings, named for assistive tools and its tooltip.
    assert!(foot.contains(
        r#"class="btn plain ico b" id="cf" aria-label="Buy Us a Coffee" title="Buy Us a Coffee""#
    ));
    assert!(
        foot.find("id=\"cf\"") < foot.find("id=\"sg\""),
        "the cup comes before Settings"
    );
    // A click says what the app menu's item says, so both open the same page.
    assert!(
        page.contains(r#"cup.addEventListener("click", () => window.ipc.postMessage("support"))"#)
    );
}

#[test]
fn the_status_bar_shows_the_projects_terminal_in_one_click() {
    let page = page("{}");
    let (_, bar) = page.split_once("id=\"status\"").expect("the status bar");
    assert!(bar.contains(r#"id="stt" aria-label="Show Terminal" title="Show Terminal""#));
    // What its key does: the project's terminal in front, else a new one.
    assert!(page.contains(
        r#"term.addEventListener("click", () => window.ipc.postMessage("key show terminal"))"#
    ));
}

#[test]
fn the_page_runs_its_one_script_by_its_hash() {
    let page = page("{}");
    let script = page
        .split_once("<script>")
        .and_then(|(_, s)| s.split_once("</script>").map(|(script, _)| script));
    let digest = crate::page::digest(script.unwrap_or_default());
    assert_eq!(
        SCRIPT_SHA384, digest,
        "strip.html's script changed: put its new SHA-384 here"
    );
    assert_eq!(PAGE.matches("<script>").count(), 1, "one script runs");
    assert!(page.contains(&format!("script-src 'sha384-{SCRIPT_SHA384}'\"")));
    let policy = page
        .split("script-src")
        .nth(1)
        .and_then(|s| s.split('"').next());
    assert!(!policy.unwrap_or_default().contains("unsafe"), "{policy:?}");
    assert!(!page.contains("{{"), "every place is filled");
}

#[test]
fn the_agents_marks_reach_the_page_as_data_that_never_ends_its_element() {
    let marks = r#"{"x":"</script><script>alert(1)</script>"}"#;
    let page = page(marks);
    // JSON's own escape of `<`, which the script's parse reads back as it was.
    let escaped = marks.replace('<', concat!("\\", "u003c"));
    assert!(page.contains(&format!("id=\"marks\">{escaped}</script>")));
    assert!(!page.contains("</script><script>alert(1)"));
}

/// The height a rule of the built page gives, in its own words (`38px`).
fn rule_height(page: &str, selector: &str) -> Option<String> {
    let rule = page.split(&format!("\n{selector}{{")).nth(1)?;
    let rule = rule.split('}').next()?;
    let height = rule.split(";height:").nth(1)?;
    height.split(';').next().map(str::to_string)
}

#[test]
fn the_page_draws_its_bars_as_tall_as_the_window_lays_them_out() {
    let page = page("{}");
    // The bar is a compact toolbar's height, the browser's toolbar `NAV`'s, the tabs' row the
    // rest of the strip.
    let px = |points: f64| Some(format!("{points}px"));
    assert_eq!(rule_height(&page, "#bar"), px(BAR));
    assert_eq!(rule_height(&page, "html[data-part=nav] #browse"), px(NAV));
    assert_eq!(rule_height(&page, "#tabs"), px(HEIGHT - BAR));
    // The documents' row is that row of tabs again, filling its own view.
    assert_eq!(DOCS, HEIGHT - BAR);
    assert!(page.contains("\nhtml[data-part=docs] #tabs{padding:0 8px;height:var(--pane-tabs);"));
    assert_eq!((BAR, NAV, HEIGHT), (38.0, 40.0, 70.0));
}

#[test]
fn the_tab_row_has_no_second_separator_for_an_empty_toolbar() {
    let styles = PAGE.split("</style>").next().unwrap_or_default();
    assert!(styles.contains("html[data-part=docs] #head{box-shadow:inset 0 -.5px"));
    assert!(
        !styles.contains("html[data-part=docs] #head.padded"),
        "the pane's own content starts below the tab row, not below an empty toolbar"
    );
}

#[test]
fn the_side_is_held_between_its_narrowest_and_widest_and_to_half_the_window() {
    // A width kept from another window: only its own bounds.
    assert_eq!(side_held(100.0, None), SIDE_MIN);
    assert_eq!(side_held(300.0, None), 300.0);
    assert_eq!(side_held(900.0, None), SIDE_MAX);
    // Dragged in a window: never more than half of it, never under the narrowest.
    assert_eq!(side_held(450.0, Some(800.0)), 400.0);
    assert_eq!(side_held(450.0, Some(1200.0)), 450.0);
    assert_eq!(side_held(300.0, Some(300.0)), SIDE_MIN);
    assert_eq!(side_widest(Some(300.0)), SIDE_MIN);
    assert_eq!(side_widest(Some(700.0)), 350.0);
    assert_eq!(side_widest(None), SIDE_MAX);
}

#[test]
fn an_empty_place_is_one_quiet_line_and_an_empty_window_its_first_commands() {
    // Each empty place says what would be there, in one line: no glyph, no button.
    for line in [
        "No Work Sessions",
        "No Matching Sessions",
        "No History",
        "No Events",
    ] {
        assert!(PAGE.contains(&format!("emptied(\"{line}\")")), "{line}");
    }
    assert!(!PAGE.contains("function doing(") && !PAGE.contains(".empty .g"));
    // The window with no tab left offers what opens one, each with its key as Settings sets it.
    let start = (PAGE.split("const STARTS = [").nth(1))
        .and_then(|rest| rest.split("];").next())
        .unwrap_or_default();
    for (id, words) in [
        ("new-work-session", "key new work session"),
        ("new-page", "key new page"),
        ("board", "key new board"),
        ("open-folder", "key open folder"),
    ] {
        assert!(
            start.contains(&format!("[\"{id}\"")) && start.contains(words),
            "{id}"
        );
    }
    // No picture and no motion of its own: the page draws nothing it does not say.
    assert!(!PAGE.contains("img-src") && !PAGE.contains("@keyframes wind"));
}

#[test]
fn the_title_bar_creates_and_the_sessions_list_starts_a_session() {
    let page = page("{}");
    assert!(page.contains("id=\"nt\" title=\"Create\" aria-label=\"Create\""));
    // The sessions' list has one quiet button of its own: a new work session, as ⌥⌘N.
    assert!(page.contains("id=\"sn\" aria-label=\"New Work Session\""));
    assert!(PAGE.contains("postMessage(\"key new work session\")"));
    assert!(!page.contains("id=\"add-work-content\""));
    assert!(!page.contains("id=\"new-chat-tab\""));
}

#[test]
fn the_documents_row_scrolls_and_never_narrows_a_tab() {
    // A tab is as wide as its name, up to a tab of the side's: more than fit scroll sideways.
    assert!(PAGE.contains("html[data-part=docs] #tabs .t{flex:none;max-width:220px;"));
    // The row is the pages' one sideways row: the one in sight is brought into view, a wheel
    // turned up and down moves it, and an edge with more past it fades.
    let page = page("{}");
    for part in ["across(row, \".t.on\")", "function across(", "\"wheel\""] {
        assert!(page.contains(part), "{part}");
    }
    assert!(
        crate::browser::frame::CSS
            .contains(".across{overflow-x:auto;overflow-y:hidden;scrollbar-width:none")
    );
}

#[test]
fn the_status_bar_draws_the_apps_items_where_its_right_side_begins() {
    let page = page("{}");
    let (_, bar) = page.split_once("id=\"status\"").expect("the status bar");
    // Before the sessions at work and Terminal, as the host lists them (status_items.rs).
    let (items, sessions) = (bar.find("id=\"sp\""), bar.find("id=\"stw\""));
    assert!(items.is_some() && items < sessions);
    assert!(page.contains("window.ST = (told) => items.replaceChildren("));
}

#[test]
fn the_status_bar_scrolls_sideways_and_cuts_no_item() {
    let page = page("{}");
    let (_, bar) = page.split_once("id=\"status\"").expect("the status bar");
    // Its items are one row inside the bar, so the bar's hairline never fades with them.
    assert!(bar.trim_start().contains("<div id=\"str\">"));
    assert!(page.contains("across(document.getElementById(\"str\"))"));
    // A narrow window scrolls the row: no item narrows and no name is cut.
    assert!(PAGE.contains("#str>.st-side{flex:none}"));
    assert!(!PAGE.contains("#status .st .n{min-width:0;overflow:hidden;text-overflow:ellipsis}"));
    // Every part is a 20 pt button that fits the 24 pt bar, its keyboard ring inside it.
    assert!(PAGE.contains("#status .b{width:20px;min-width:20px;height:20px}"));
    assert!(PAGE.contains("#status :is(.st,.b):focus-visible{outline:2px solid var(--focus);"));
}

#[test]
fn the_strips_other_rows_of_words_scroll_sideways_rather_than_cut() {
    let page = page("{}");
    // The offer bar's sentence scrolls between its edge and its buttons, as the composer's
    // status line does; the Files view's band names the folder whole, beside its menu.
    assert!(page.contains("across(document.querySelector(\"#offer .says\"))"));
    assert!(page.contains("across(folderName)"));
    for cut in [
        "#offer .says{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis",
        "#fhn{flex:1;min-width:0;padding:0 4px;color:var(--ink-2);font-size:13px;line-height:16px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis",
    ] {
        assert!(!PAGE.contains(cut), "{cut}");
    }
    // The search's scopes are the same row, the chosen one kept in view.
    assert!(page.contains("sx-scopes across"));
}
