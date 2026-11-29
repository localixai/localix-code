//! Git comparison paths stay relative to the project.

use super::*;

#[test]
fn a_diff_only_accepts_project_relative_paths() {
    assert!(relative(Path::new("src/a file.rs")));
    for path in ["", "../outside", "src/../file", "/etc/passwd"] {
        assert!(!relative(Path::new(path)), "{path}");
    }
}
