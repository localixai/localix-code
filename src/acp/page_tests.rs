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
        "the chat bundle or kit changed: run bun run build in scripts/ui"
    );
    let page = page("desk · agent · <x>");
    assert!(page.contains(&format!("script-src 'sha384-{SCRIPT_SHA384}'")));
    assert!(!page.contains("<x>"));
    assert!(page.contains("<body><div id=\"chat\"></div><script>"));
    assert!(!SCRIPT.to_ascii_lowercase().contains("</script"));
    assert!(!SCRIPT.contains("<!--"));
}

#[test]
fn a_frame_is_a_call_with_data_and_its_link() {
    assert_eq!(frame("closed", "null", 7), "A(\"closed\",null,7)");
    assert!(begun(Path::new("/p"), false).contains("\"folder\":\"/p\""));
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
