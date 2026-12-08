//! Tests of `settings_flag`: a page's flag kept, told to every page, and outliving the run.

use serde_json::json;

use super::super::{Settings, look_script};
use crate::testing::Scratch;

#[test]
fn a_page_flag_is_kept_for_every_page_and_a_cleared_one_is_not_kept() {
    let mut settings = Settings::default();
    settings
        .change(&json!({"flag": ["welcome-seen", true]}))
        .unwrap();
    assert_eq!(settings.page_flags.get("welcome-seen"), Some(&true));
    // Every page is told them as it starts, a new chat's too.
    let script = look_script(&settings);
    assert!(
        script.contains(r#""flags":{"welcome-seen":true}"#),
        "{script}"
    );
    // Cleared, it is gone rather than kept as false.
    settings
        .change(&json!({"flag": ["welcome-seen", false]}))
        .unwrap();
    assert!(settings.page_flags.is_empty());
    // A flag is named as the pages name theirs, and is a yes or a no.
    for wrong in [
        json!({"flag": ["", true]}),
        json!({"flag": ["Welcome Seen", true]}),
        json!({"flag": ["welcome-seen", "yes"]}),
        json!({"flag": [&"x".repeat(65), true]}),
    ] {
        assert!(settings.clone().change(&wrong).is_err(), "{wrong}");
    }
}

#[test]
fn page_flags_outlive_the_run() {
    let scratch = Scratch::new();
    let file = scratch.path().join("settings.json");
    let mut settings = Settings::default();
    settings
        .change(&json!({"flag": ["hint-seen", true]}))
        .unwrap();
    settings.write(&file).unwrap();
    assert_eq!(
        Settings::read(&file).page_flags.get("hint-seen"),
        Some(&true)
    );
}
