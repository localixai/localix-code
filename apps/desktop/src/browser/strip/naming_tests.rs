//! A work session named in the side: what the page posts, read as the session and its words.

use super::*;

#[test]
fn a_session_named_in_the_side_is_one_line_of_at_most_sixty_characters() {
    assert_eq!(
        naming("name t3 Release  prep "),
        Some((Key::Term(3), "Release prep".to_string()))
    );
    assert_eq!(
        naming("name t3"),
        Some((Key::Term(3), String::new())),
        "no words: by its number"
    );
    let long = format!("name t3 {}", "a".repeat(80));
    assert_eq!(
        naming(&long).map(|(_, words)| words.chars().count()),
        Some(60)
    );
    assert_eq!(naming("name nothing words"), None);
    assert_eq!(naming("show t3"), None);
}
