//! Tests of the phone's groups named in a server's `/etc/group`.

use super::*;

const UBUNTU: &str = "root:x:0:\nusers:x:100:\n";

#[test]
fn each_group_the_file_lacks_is_added_once() {
    assert_eq!(
        with_groups(UBUNTU, &[3003, 9997, 3003]).as_deref(),
        Some("root:x:0:\nusers:x:100:\naid_3003:x:3003:\naid_9997:x:9997:\n")
    );
}

#[test]
fn a_file_that_names_them_all_is_left_as_it_is() {
    assert_eq!(with_groups(UBUNTU, &[0, 100]), None);
    let added = with_groups(UBUNTU, &[3003]).unwrap_or_default();
    assert_eq!(with_groups(&added, &[3003]), None);
}

#[test]
fn a_file_with_no_last_newline_gets_one_first() {
    assert_eq!(
        with_groups("root:x:0:", &[50233]).as_deref(),
        Some("root:x:0:\naid_50233:x:50233:\n")
    );
}
