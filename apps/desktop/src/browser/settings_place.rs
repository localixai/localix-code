//! A place of Settings the app takes the person to: a section the page names, brought into view
//! and lit (`page/reveal.ts`). The status bar's localixd goes to localixd, an update to Updates.

/// A place of Settings the app takes the person to: a section its page names (`id` or
/// `data-target` in `ui/shells/preferences.tsx` and `localixd-section.tsx`), brought into view
/// and lit (`page/reveal.ts`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::browser) enum SettingsPlace {
    Appearance,
    Terminal,
    Agents,
    Localixd,
    Updates,
}

impl SettingsPlace {
    /// The place as a click and the page name it: `localixd`.
    pub(in crate::browser) fn name(self) -> &'static str {
        match self {
            Self::Appearance => "appearance",
            Self::Terminal => "terminal",
            Self::Agents => "agents",
            Self::Localixd => "localixd",
            Self::Updates => "updates",
        }
    }

    /// The place `name` names, as `name` gives it.
    pub(in crate::browser) fn parse(name: &str) -> Option<Self> {
        [
            Self::Appearance,
            Self::Terminal,
            Self::Agents,
            Self::Localixd,
            Self::Updates,
        ]
        .into_iter()
        .find(|place| place.name() == name)
    }
}

#[cfg(test)]
#[path = "settings_place_tests.rs"]
mod tests;
