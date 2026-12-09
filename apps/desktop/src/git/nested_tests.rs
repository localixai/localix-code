//! The repository a path under a project belongs to, among those localixd lists: the deepest
//! holding it, the project's own otherwise, and no path out of the project.

use std::path::Path;

use super::super::port::fake::Fake;
use super::{owner, split};

#[test]
fn a_path_belongs_to_the_deepest_repository_holding_it() {
    let repos = ["".into(), "api".into(), "api/vendor/lib".into()];
    assert_eq!(owner(&repos, "api/src/main.rs"), "api");
    assert_eq!(owner(&repos, "api/vendor/lib/src/x.rs"), "api/vendor/lib");
    assert_eq!(owner(&repos, "README.md"), "");
    assert_eq!(
        owner(&repos, "apis/x.rs"),
        "",
        "a name that only starts the same"
    );
    assert_eq!(
        owner(&repos, "api"),
        "",
        "the folder itself is its parent's entry"
    );
}

#[test]
fn a_path_is_split_into_its_repositorys_folder_and_the_path_under_it() {
    let root = Path::new("/w/shop");
    let fake = Fake::new();
    *crate::lock(&fake.repos) = vec![String::new(), "api".into()];
    assert_eq!(
        split(&*fake, root, "api/src/main.rs"),
        (root.join("api"), "src/main.rs".to_string())
    );
    assert_eq!(
        split(&*fake, root, "README.md"),
        (root.to_path_buf(), "README.md".to_string())
    );
    assert_eq!(
        split(&*fake, root, "../api/x"),
        (root.to_path_buf(), "../api/x".to_string()),
        "no path out of the project"
    );
}
