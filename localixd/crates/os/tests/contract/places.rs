//! [`Places`]: the person's places are read from the environment it is given, never the process's.

use std::collections::BTreeMap;

use localixd_os::{Native, Places as _};

/// An environment naming the home `home` by every variable this system reads it from.
fn naming(home: &str) -> BTreeMap<String, String> {
    (Native::home_variables().iter())
        .map(|name| ((*name).to_owned(), home.to_owned()))
        .collect()
}

#[test]
fn the_home_is_the_one_the_environment_names() {
    let home = std::env::temp_dir().join("person");
    let home = home.to_string_lossy().into_owned();
    let env = naming(&home);
    assert_eq!(Native::home(&env), Some(home.as_str()));
    assert_eq!(Native::home(&BTreeMap::new()), None);
    assert!(Native::state_dir(&env).starts_with(&home));
}

#[test]
fn the_cache_is_a_folder_of_its_own() {
    let person = std::env::temp_dir().join("person");
    let cache = Native::cache_dir(&naming(&person.to_string_lossy()), &person);
    assert!(cache.is_absolute(), "{}", cache.display());
    assert_ne!(cache, person);
}

#[test]
fn the_base_environment_passes_the_path_and_the_home() {
    let base = Native::base_environment();
    assert!(base.contains(&"PATH") || base.contains(&"Path"));
    for name in Native::home_variables() {
        assert!(base.contains(name), "{name}");
    }
}

#[test]
fn a_browsers_folder_is_in_the_home_and_each_browser_is_named_once() {
    let person = std::env::temp_dir().join("person");
    let folders = Native::browser_folders(&person);
    let mut names: Vec<&str> = folders.iter().map(|browser| browser.name).collect();
    names.sort_unstable();
    names.dedup();
    assert_eq!(names.len(), folders.len());
    for browser in &folders {
        assert!(
            browser.folder.starts_with(&person),
            "{}",
            browser.folder.display()
        );
        assert_ne!(browser.folder, person);
    }
}

#[test]
fn a_real_path_is_absolute_plain_and_its_own_real_path() {
    let dir = tempfile::tempdir().unwrap();
    let inner = dir.path().join("Inner");
    std::fs::create_dir(&inner).unwrap();
    let real = Native::real(&inner.join("..").join("Inner")).unwrap();
    assert!(real.is_absolute(), "{}", real.display());
    // The verbatim form is the system's own; a client is told the path a person writes.
    assert!(
        !real.to_string_lossy().starts_with(r"\\?\"),
        "{}",
        real.display()
    );
    assert!(real.ends_with("Inner"));
    assert_eq!(Native::real(&real).unwrap(), real);
    assert!(Native::real(&dir.path().join("missing")).is_err());
}
