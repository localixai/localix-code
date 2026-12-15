//! What macOS would change in what the person types into the app: straight quotes made curly,
//! two hyphens made a dash, their text shortcuts expanded, a word corrected as they type. In
//! Localix Code what is typed is a command, code, a path or JSON as often as words, and each of
//! those changes what it means (`grep "a"` sent as `grep “a”`), so the app's web views do none of
//! them. They are the app's defaults, registered at its start before its first web view, never
//! written: the person's settings for every other app stay as they are, and one they set for this
//! app (`defaults write ai.localix.code …`) still wins. Misspelled words are still underlined.

/// WebKit's own names for what it changes as the person types (its text checker reads each, and
/// only when one is unset follows the system's setting).
pub(crate) const OFF: [&str; 4] = [
    "WebAutomaticQuoteSubstitutionEnabled",
    "WebAutomaticDashSubstitutionEnabled",
    "WebAutomaticTextReplacementEnabled",
    "WebAutomaticSpellingCorrectionEnabled",
];

/// Registers each of `OFF` as off for this app, before the first web view reads them.
pub(crate) fn turn_off() {
    localix_macos::defaults::register_off(&OFF);
}

#[cfg(test)]
mod tests {
    use super::OFF;

    #[test]
    fn every_change_to_what_is_typed_is_off_and_spelling_is_still_underlined() {
        for change in [
            "QuoteSubstitution",
            "DashSubstitution",
            "TextReplacement",
            "SpellingCorrection",
        ] {
            assert!(
                OFF.contains(&format!("WebAutomatic{change}Enabled").as_str()),
                "{change}"
            );
        }
        assert!(
            OFF.iter()
                .all(|key| !key.contains("ContinuousSpellChecking"))
        );
    }
}
