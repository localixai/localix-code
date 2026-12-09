//! The page of the chat: its script runs by its hash, and what it is told is a call with data.

use super::*;
use base64::Engine as _;

fn digest(text: &str) -> String {
    use sha2::Digest as _;
    base64::engine::general_purpose::STANDARD.encode(sha2::Sha384::digest(text.as_bytes()))
}

#[test]
fn the_script_runs_by_its_hash() {
    assert_eq!(
        SCRIPT_SHA384,
        digest(SCRIPT),
        "the chat bundle or kit changed: run bun run build in ui"
    );
    let page = page("desk · agent · <x>");
    assert!(page.contains(&format!("script-src 'sha384-{SCRIPT_SHA384}'")));
    assert!(!page.contains("<x>"));
    assert!(page.contains("<div id=\"chat\"></div><script>"));
    assert!(!SCRIPT.to_ascii_lowercase().contains("</script"));
    assert!(!SCRIPT.contains("<!--"));
}

#[test]
fn the_chat_finds_with_the_window_s_one_find_row() {
    // Its row is the one every page that finds shows, above the chat, and its words and keys
    // come with the script: what the window's Find calls (`findText`) is there.
    let page = page("chat");
    let row = page.find(crate::page::FIND_ROW).expect("the find row");
    assert!(row < page.find("<div id=\"chat\">").expect("the root"));
    assert!(SCRIPT.contains("function findText(") && SCRIPT.contains("function findRow("));
}

#[test]
fn the_chat_shows_pictures_it_was_given_and_fetches_none() {
    // A tool's picture (a screenshot, an image it read) arrives as data in the update; the page
    // may draw it, and still loads nothing from anywhere.
    let page = page("chat");
    assert!(page.contains("img-src data:;"));
    assert!(!page.contains("img-src data: http") && !page.contains("img-src *"));
    assert!(!crate::page::bundled("x", "x", "", "", "h").contains("img-src"));
}

#[test]
fn the_chat_draws_its_icon_font_from_inside_the_page_and_loads_none() {
    let page = page("chat");
    assert!(page.contains("font-src data:;"));
    assert!(page.contains("data:font/ttf;base64,"));
    assert!(!page.contains("font-src *") && !page.contains("font-src data: http"));
}

#[test]
fn a_frame_is_a_call_with_data_and_its_link() {
    assert_eq!(frame("closed", "null", 7), "A(\"closed\",null,7)");
    assert!(begun(Path::new("/p"), false, None, None).contains("\"folder\":\"/p\""));
}

#[test]
fn a_link_begins_with_the_chat_its_tab_kept() {
    let said: Value =
        serde_json::from_str(&begun(Path::new("/p"), false, Some("s-1"), None)).unwrap();
    assert_eq!(said["kept"], "s-1");
    let said: Value = serde_json::from_str(&begun(Path::new("/p"), false, None, None)).unwrap();
    assert!(said["kept"].is_null());
    assert!(said["mcp"].is_null());
}

#[test]
fn a_link_begins_with_where_its_agents_reach_the_window() {
    let access = crate::kind::Access {
        url: "http://127.0.0.1:9/mcp".into(),
        token: "t0k".into(),
    };
    let said: Value =
        serde_json::from_str(&begun(Path::new("/p"), false, None, Some(&access))).unwrap();
    assert_eq!(
        said["mcp"],
        serde_json::json!({"url": "http://127.0.0.1:9/mcp", "token": "t0k"})
    );
}

#[test]
fn what_one_read_brought_is_one_call_in_order() {
    let messages = ["{\"id\":1}".to_owned(), "{\"b\": 2}".to_owned()];
    assert_eq!(
        batch(&messages, 3),
        "A(\"batch\",[{\"id\":1},{\"b\": 2}],3)"
    );
    assert_eq!(batch(&messages[..1], 4), "A(\"batch\",[{\"id\":1}],4)");
}

#[test]
fn the_welcome_is_the_chat_s_own_page_marked_as_the_welcome() {
    // The window lays it over all it holds (`Kind::welcome`); its script is the chat's, run by
    // the same hash, and only its root says it is the welcome.
    let welcome = welcome();
    assert!(welcome.contains("<html data-welcome>"));
    assert!(welcome.contains(&format!("script-src 'sha384-{SCRIPT_SHA384}'")));
    assert!(welcome.contains("<div id=\"chat\"></div><script>"));
    assert!(!page("chat").contains("<html data-welcome"));
}
