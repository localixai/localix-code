//! A file tab read by an agent: its screenshot is its text, and what would act on a page (keys,
//! a click, a script, an address) is refused with nothing done.

use serde_json::json;

use super::super::tests::{caller, desk};
use crate::testing::Scratch;

#[test]
fn a_files_screenshot_is_its_text_and_nothing_that_would_act_on_it_is_taken() {
    let scratch = Scratch::new();
    scratch.file("src/main.rs", "fn main() {}\n");
    let desk = desk();
    let me = caller(&desk, scratch.path(), None);
    let open = json!({"action": "open", "kind": "file", "path": "src/main.rs"});
    desk.act(&me.call(), &open).unwrap();
    let shot = desk
        .act(&me.call(), &json!({"action": "screenshot", "tab": "f1"}))
        .unwrap();
    assert_eq!(shot.report, "A file is read as text: it is below.");
    assert_eq!(shot.state.as_deref(), Some("fn main() {}\n"));
    assert!(shot.shot.is_none());
    let acting_fields = [
        ("keys", json!(["Enter"])),
        ("click", json!("e1")),
        ("script", json!("1")),
        ("url", json!("https://example.com")),
    ];
    for (field, value) in acting_fields {
        let acting = json!({"action": "interact", "tab": "f1", field: value});
        let refused = desk.window(&me.call(), &acting).unwrap_err();
        let said = refused.message();
        assert!(
            said.contains(&format!("a file tab takes no `{field}`")),
            "{said}"
        );
        assert!(said.contains("nothing was done"), "{said}");
    }
    // Refused, it is unchanged on the disk.
    assert_eq!(
        std::fs::read_to_string(scratch.path().join("src/main.rs")).unwrap(),
        "fn main() {}\n"
    );
}
