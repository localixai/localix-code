//! Settings opened at a place it names: the click that says so, and no place it does not have.

use super::SettingsPlace;
use crate::browser::strip::{Click, Keyed, click};

#[test]
fn settings_opens_at_a_place_it_names_and_no_other() {
    assert_eq!(Keyed::parse("settings"), Some(Keyed::Settings(None)));
    let at = Keyed::parse("settings localixd");
    assert_eq!(at, Some(Keyed::Settings(Some(SettingsPlace::Localixd))));
    assert_eq!(SettingsPlace::Updates.name(), "updates");
    for said in ["settings nowhere", "settings ", "settings localixd x"] {
        assert_eq!(Keyed::parse(said), None, "{said}");
    }
    assert_eq!(
        click("key settings updates"),
        Some(Click::Key(Keyed::Settings(Some(SettingsPlace::Updates))))
    );
}
