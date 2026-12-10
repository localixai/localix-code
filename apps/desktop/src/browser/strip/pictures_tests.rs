//! Tests of what a tab of the strip is pictured by: the file it shows, whose picture from the
//! tree it is given.

use super::super::shown_file;

#[test]
fn a_tab_that_shows_a_file_is_given_that_files_picture() {
    assert_eq!(
        shown_file("file", false, "/p/src/parse.rs", "parse.rs").as_deref(),
        Some("parse.rs")
    );
    // A file's comparison, by the name its title begins with.
    assert_eq!(
        shown_file("git-diff", true, "", "lib.rs · Diff").as_deref(),
        Some("lib.rs")
    );
    assert_eq!(shown_file("chat", false, "", "Chat"), None);
    assert_eq!(shown_file("term", false, "", "parse.rs"), None);
}
