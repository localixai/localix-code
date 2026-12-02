//! Tests of the diff kind: one tab per path, the role the desk finds it by, its title, and what
//! its page may post.

use serde_json::json;

use super::{Diff, Posted};
use crate::kind::Kind;

#[test]
fn a_comparison_shows_one_path_and_is_titled_by_its_file() {
    let diff = Diff::new(|_| "file", |_| None);
    assert!(diff.compares());
    let model = json!({"path": "src/a file.rs", "sections": []});
    assert_eq!(diff.shows(&model).as_deref(), Some("src/a file.rs"));
    assert_eq!(diff.title_for(&model), "a file.rs · Diff");
    assert_eq!(diff.shows(&json!({})), None);
}

#[test]
fn the_page_posts_blocks_files_and_refreshes() {
    let hunk = r#"{"op":"hunk","action":"stage","section":"changes",
        "block":{"oldStart":2,"oldLines":1,"newStart":2,"newLines":1,"lines":["-a","+b"]}}"#;
    assert!(matches!(
        serde_json::from_str::<Posted>(hunk),
        Ok(Posted::Hunk { .. })
    ));
    let file = r#"{"op":"file","action":"discard"}"#;
    assert!(matches!(
        serde_json::from_str::<Posted>(file),
        Ok(Posted::File { .. })
    ));
    assert!(matches!(
        serde_json::from_str::<Posted>(r#"{"op":"refresh"}"#),
        Ok(Posted::Refresh)
    ));
    assert!(serde_json::from_str::<Posted>(r#"{"op":"rm"}"#).is_err());
}
