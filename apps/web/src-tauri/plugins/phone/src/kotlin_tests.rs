//! The Kotlin classes the crate's Tauri plugins register: one each. Tauri keys a plugin's Kotlin
//! side by the plugin's name, so a second class registered under one name replaces the first and
//! every command of that plugin reaches the wrong class.

#![allow(clippy::unwrap_used)]

use std::collections::BTreeSet;

use super::{KOTLIN, PAGES, PHONE, class_of};

#[test]
fn each_tauri_plugin_has_one_kotlin_class_and_each_class_one_plugin() {
    let names: BTreeSet<&str> = KOTLIN.iter().map(|(name, _)| *name).collect();
    let classes: BTreeSet<&str> = KOTLIN.iter().map(|(_, class)| *class).collect();
    assert_eq!(names.len(), KOTLIN.len(), "a plugin name twice: {KOTLIN:?}");
    assert_eq!(classes.len(), KOTLIN.len(), "a class twice: {KOTLIN:?}");
    assert_eq!(class_of(PHONE), Some("PhonePlugin"));
    assert_eq!(class_of(PAGES), Some("PagesPlugin"));
    assert_eq!(class_of("localix-other"), None);
}

#[test]
fn a_kotlin_class_is_registered_from_the_table_alone() {
    let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/src");
    let mut calls = 0;
    let mut stack = vec![std::path::PathBuf::from(dir)];
    while let Some(path) = stack.pop() {
        if path.is_dir() {
            stack.extend(
                std::fs::read_dir(&path)
                    .unwrap()
                    .map(|entry| entry.unwrap().path()),
            );
        } else if path.extension().is_some_and(|ext| ext == "rs")
            && !path.ends_with("kotlin_tests.rs")
        {
            let text = std::fs::read_to_string(&path).unwrap();
            calls += text.matches(".register_android_plugin(").count();
        }
    }
    assert_eq!(calls, 1, "only `kotlin::register` registers a class");
}
