//! Tests of `dropped`: files let go over a terminal typed as the shell reads their paths.

use std::path::PathBuf;

use super::{escaped, typed};

#[test]
fn a_plain_path_is_typed_as_it_is_and_a_space_after_it() {
    let paths = [PathBuf::from("/Users/me/shot.png")];
    assert_eq!(typed(&paths), "/Users/me/shot.png ");
}

#[test]
fn what_a_shell_would_read_otherwise_is_escaped() {
    assert_eq!(
        escaped("/tmp/Screen Shot (2).png"),
        r"/tmp/Screen\ Shot\ \(2\).png"
    );
    assert_eq!(
        escaped("/tmp/a'b\"c$d&e;f!g"),
        r#"/tmp/a\'b\"c\$d\&e\;f\!g"#
    );
    assert_eq!(
        escaped("/tmp/x*?[]{}<>|#~`\\"),
        r"/tmp/x\*\?\[\]\{\}\<\>\|\#\~\`\\"
    );
    assert_eq!(escaped("/tmp/tab\there"), "/tmp/tab\\\there");
}

#[test]
fn letters_of_any_script_stay_as_they_are() {
    assert_eq!(
        escaped("/tmp/Снимок-экрана_1.png"),
        "/tmp/Снимок-экрана_1.png"
    );
}

#[test]
fn several_files_are_one_line_each_path_followed_by_a_space() {
    let paths = [
        PathBuf::from("/a/one.png"),
        PathBuf::from("/b/two words.jpg"),
    ];
    assert_eq!(typed(&paths), r"/a/one.png /b/two\ words.jpg ");
}

#[test]
fn nothing_dropped_types_nothing() {
    assert_eq!(typed(&[]), "");
}
