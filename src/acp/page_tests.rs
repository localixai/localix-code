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
fn a_frame_is_a_call_with_data() {
    assert_eq!(frame("recv", "{\"id\":1}"), "A(\"recv\",{\"id\":1})");
    assert!(begun(Path::new("/p")).contains("\"folder\":\"/p\""));
}
