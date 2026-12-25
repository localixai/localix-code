//! The window's material follows the page's colour scheme, as the page tells it (`look`): the
//! dark material (`hudWindow`) under a dark page and the light one (`sidebar`) under a light page,
//! always active, so a window an agent works in while another app is key is never a flat grey
//! (docs/ui.md "Glass"); the window's own appearance follows too, for its buttons and menus.

use tauri::utils::config::WindowEffectsConfig;
use tauri::window::{Effect, EffectState};
use tauri::{Theme, WebviewWindow};

/// The material for a light page or a dark one.
pub(super) fn material(light: bool) -> Effect {
    if light {
        Effect::Sidebar
    } else {
        Effect::HudWindow
    }
}

/// The window effects configuration for a light or dark appearance.
pub(super) fn effects(light: bool) -> WindowEffectsConfig {
    WindowEffectsConfig {
        effects: vec![material(light)],
        state: Some(EffectState::Active),
        radius: None,
        color: None,
        interactive: false,
    }
}

/// Aligns a window's initial vibrancy material to its current system theme before first paint.
pub(super) fn apply_initial(window: &WebviewWindow) {
    let is_light = matches!(window.theme(), Ok(Theme::Light));
    if let Err(error) = window.set_effects(effects(is_light)) {
        eprintln!("the window's initial material was not set: {error}");
    }
}

/// The appearance the window is fixed to; none where the page `follows` the system. A fixed window
/// answers the page's own question of the system's scheme, which would then never change.
fn fixed(light: bool, follows: bool) -> Option<Theme> {
    let theme = if light { Theme::Light } else { Theme::Dark };
    (!follows).then_some(theme)
}

/// The page says whether it is light, whether that `follows` the system, and whether it is solid
/// (Glass Off, Reduce Transparency): the window takes that appearance, and its vibrancy material or
/// none under an opaque page.
#[tauri::command]
pub(crate) fn look(window: WebviewWindow, light: bool, follows: bool, solid: bool) {
    if let Err(error) = window.set_theme(fixed(light, follows)) {
        eprintln!("the window's appearance was not set: {error}");
    }
    if let Err(error) = window.set_effects((!solid).then(|| effects(light))) {
        eprintln!("the window's material was not set: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::{fixed, material};
    use tauri::Theme;
    use tauri::window::Effect;

    #[test]
    fn a_light_page_lies_on_the_light_material_and_a_dark_one_on_the_dark() {
        assert!(matches!(material(true), Effect::Sidebar));
        assert!(matches!(material(false), Effect::HudWindow));
    }

    #[test]
    fn only_an_appearance_the_person_fixed_is_fixed_on_the_window() {
        assert_eq!(fixed(true, false), Some(Theme::Light));
        assert_eq!(fixed(false, false), Some(Theme::Dark));
        assert_eq!(fixed(true, true), None);
        assert_eq!(fixed(false, true), None);
    }
}
