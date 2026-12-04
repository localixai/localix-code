//! Tests of `settings_access`: agents reach the window unless the person turned it off, and a
//! file from before the setting keeps it on.

use serde_json::json;

use super::AgentAccess;
use crate::browser::settings::Settings;

#[test]
fn agents_reach_the_window_unless_the_person_turned_it_off() {
    let mut settings = Settings::default();
    assert_eq!(settings.agent_access, AgentAccess::On);
    assert_eq!(settings.page()["defaults"]["agent_access"], "on");
    settings.change(&json!({"agent_access": "off"})).unwrap();
    assert_eq!(settings.page()["settings"]["agent_access"], "off");
    assert!(
        settings
            .change(&json!({"agent_access": "sometimes"}))
            .is_err()
    );
    let kept: Settings = serde_json::from_str(r#"{"theme": "dark"}"#).unwrap();
    assert_eq!(kept.agent_access, AgentAccess::On);
}
