//! Tests of `log`, from what `git log --format=%H%x00%ct%x00%s` prints.

use super::{Commit, is_named, parse};

#[test]
fn commits_are_read_newest_first_with_their_subject_and_time() {
    let sha = "0123456789abcdef0123456789abcdef01234567";
    let other = "fedcba9876543210fedcba9876543210fedcba98";
    let said = format!(
        "{sha}\x001764460800\x00Fix the tree: a tab\tand more\n{other}\x001764374400\x00\n"
    );
    assert_eq!(
        parse(&said),
        [
            Commit {
                sha: sha.into(),
                subject: "Fix the tree: a tab\tand more".into(),
                when: 1_764_460_800,
            },
            Commit {
                sha: other.into(),
                subject: String::new(),
                when: 1_764_374_400,
            },
        ]
    );
}

#[test]
fn a_line_that_is_no_commit_is_passed_over() {
    let sha = "0123456789abcdef0123456789abcdef01234567";
    let said =
        format!("warning: refname is ambiguous\n{sha}\x00soon\x00Words\n\n{sha}\x0012\x00Kept\n");
    let read = parse(&said);
    assert_eq!(read.len(), 1);
    assert_eq!(read[0].subject, "Kept");
}

#[test]
fn only_a_commit_name_of_hex_digits_is_taken_from_a_page() {
    assert!(is_named("0123abc"));
    assert!(is_named(&"a".repeat(40)));
    assert!(is_named(&"b".repeat(64)));
    for wrong in [
        "",
        "abc",
        "HEAD",
        "--all",
        "0123abg",
        "-0123abc",
        &"c".repeat(65),
    ] {
        assert!(!is_named(wrong), "{wrong}");
    }
}
