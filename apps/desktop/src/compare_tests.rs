//! A turn's changes as the diff page is given them: one file named in the header with its
//! picture, several each under its path with the counts summed, none or too much said plainly.

use serde_json::{Value, json};

use super::*;

fn compare() -> Compare {
    Compare::new(|_| "ts", |_| Some("<svg/>"))
}

fn file(path: &str, added: u64, removed: u64) -> Value {
    json!({ "path": path, "patch": "@@ -1,1 +1,1 @@\n-a\n+b", "added": added, "removed": removed })
}

#[test]
fn one_files_change_names_the_file_and_its_section_the_change() {
    let model = compare()
        .model(&json!({ "title": "cart.ts (Edit)", "files": [file("src/cart.ts", 1, 1)] }));
    assert_eq!(model["path"], "src/cart.ts");
    assert_eq!(model["drawing"], "<svg/>");
    assert_eq!(
        (model["added"].as_u64(), model["removed"].as_u64()),
        (Some(1), Some(1))
    );
    assert_eq!(model["sections"][0]["title"], "cart.ts (Edit)");
    assert_eq!(model["error"], Value::Null);
}

#[test]
fn a_turns_changes_are_each_file_under_its_path_the_counts_summed() {
    let files = [file("src/cart.ts", 8, 4), file("src/cart.test.ts", 12, 3)];
    let model = compare().model(&json!({ "title": "2 files changed", "files": files }));
    assert_eq!(model["path"], Value::Null);
    assert_eq!(model["title"], "2 files changed");
    assert_eq!(
        (model["added"].as_u64(), model["removed"].as_u64()),
        (Some(20), Some(7))
    );
    let titles: Vec<&str> = (model["sections"].as_array().unwrap().iter())
        .map(|section| section["title"].as_str().unwrap())
        .collect();
    assert_eq!(titles, ["src/cart.ts", "src/cart.test.ts"]);
}

#[test]
fn opened_again_with_nothing_or_too_much_it_says_so() {
    let gone = compare().model(&Value::Null);
    assert!(
        gone["error"]
            .as_str()
            .unwrap()
            .contains("open them again from the chat")
    );
    let huge = json!({ "path": "a", "patch": "x".repeat(MOST + 1), "added": 1, "removed": 0 });
    let large = compare().model(&json!({ "title": "a", "files": [huge] }));
    assert!(large["error"].as_str().unwrap().contains("too large"));
    assert!(compare().title_for(&json!({ "title": "a\u{7}b" })) == "ab");
}
