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

/// Empty effects config used when vibrancy is disabled (Glass Off / Reduce Transparency).
pub(super) fn solid_effects() -> WindowEffectsConfig {
    WindowEffectsConfig {
        effects: vec![],
        state: None,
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

/// The page says whether it is light (and optionally solid): the window takes that appearance and
/// either its vibrancy material or clears vibrancy when the page is opaque.
#[tauri::command]
pub(crate) fn look(window: WebviewWindow, light: bool, solid: Option<bool>) {
    let theme = if light { Theme::Light } else { Theme::Dark };
    if let Err(error) = window.set_theme(Some(theme)) {
        eprintln!("the window's appearance was not set: {error}");
    }
    let config = if solid.unwrap_or(false) {
        solid_effects()
    } else {
        effects(light)
    };
    if let Err(error) = window.set_effects(config) {
        eprintln!("the window's material was not set: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::material;
    use tauri::window::Effect;

    #[test]
    fn a_light_page_lies_on_the_light_material_and_a_dark_one_on_the_dark() {
        assert!(matches!(material(true), Effect::Sidebar));
        assert!(matches!(material(false), Effect::HudWindow));
    }
}
