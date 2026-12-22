//! What the window tells the page (docs/ui.md "What the pages are told"): it has glass and the
//! system's buttons over its bar (`data-glass`, `data-buttons`, the buttons only out of full
//! screen), Reduce Transparency (`data-reduced`) and Increase Contrast (`data-contrast`), which
//! WebKit does not tell a page, full screen (`data-full`), and another window key
//! (`data-inactive`). Told before the page draws (an init script), as it loads, and again on every
//! change of focus, size or the system's accessibility settings (`tell_all`), read anew each time,
//! so one changed in System Settings is seen in the window behind it at once. A press on the bar's
//! empty part moves the window, and two zoom it, as a title bar's do.

use objc2_app_kit::NSWorkspace;
use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Manager, Window, WindowEvent, Wry};

/// The window's state as the page is told it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub(super) struct Told {
    pub(super) reduced: bool,
    pub(super) contrast: bool,
    pub(super) full: bool,
    pub(super) inactive: bool,
}

/// The system's accessibility settings now.
fn system() -> (bool, bool) {
    let workspace = NSWorkspace::sharedWorkspace();
    (
        workspace.accessibilityDisplayShouldReduceTransparency(),
        workspace.accessibilityDisplayShouldIncreaseContrast(),
    )
}

/// The script that puts `told` on the page's root, once the root is there.
pub(super) fn script(told: Told) -> String {
    let marks = [
        ("glass", true),
        ("buttons", !told.full),
        ("reduced", told.reduced),
        ("contrast", told.contrast),
        ("full", told.full),
        ("inactive", told.inactive),
    ];
    let sets: Vec<String> = marks
        .iter()
        .map(|(name, on)| format!("r.toggleAttribute('data-{name}', {on});"))
        .collect();
    format!(
        "(() => {{ const put = () => {{ const r = document.documentElement; if (!r) return false; {} return true; }}; \
         if (!put()) {{ const o = new MutationObserver(() => {{ if (put()) o.disconnect(); }}); o.observe(document, {{ childList: true }}); }} }})();",
        sets.join(" ")
    )
}

/// A press on a title bar or drag strip's empty ground (none of its controls) moves the window;
/// two zoom it.
const BAR: &str = "(() => { const bare = (e) => e.button === 0 && e.target instanceof Element \
  && e.target.closest('.lx-window #bar, .lx-window .lx-title-line, [data-window-drag]') && !e.target.closest('button, a, input, select, [role]'); \
  const call = (name) => window.__TAURI_INTERNALS__?.invoke('plugin:window|' + name); \
  document.addEventListener('mousedown', (e) => { if (bare(e) && e.detail === 1) call('start_dragging'); }); \
  document.addEventListener('dblclick', (e) => { if (bare(e)) call('internal_toggle_maximize'); }); })();";

/// Whether `event` may change what the page is told.
pub(super) fn changes(event: &WindowEvent) -> bool {
    matches!(
        event,
        WindowEvent::Focused(_) | WindowEvent::Resized(_) | WindowEvent::ThemeChanged(_)
    )
}

/// The state of `window` now.
fn now(window: &Window) -> Told {
    let (reduced, contrast) = system();
    Told {
        reduced,
        contrast,
        full: window.is_fullscreen().unwrap_or(false),
        inactive: !window.is_focused().unwrap_or(true),
    }
}

/// Tells the page in `window` its state now.
pub(super) fn tell(window: &Window) {
    let told = script(now(window));
    let page = window.app_handle().get_webview_window(window.label());
    if let Some(Err(error)) = page.map(|page| page.eval(told)) {
        eprintln!("the page was not told the window's state: {error}");
    }
}

/// Tells every window's page its state now: a setting of the whole system changed.
pub(super) fn tell_all(app: &AppHandle) {
    for page in app.webview_windows().values() {
        tell(&page.as_ref().window());
    }
}

/// The plugin that tells the page before it draws and as it loads, and moves the window by its bar.
pub(super) fn plugin() -> TauriPlugin<Wry> {
    let (reduced, contrast) = system();
    let first = Told {
        reduced,
        contrast,
        ..Told::default()
    };
    tauri::plugin::Builder::<Wry>::new("localix-window")
        .js_init_script(format!("{}\n{BAR}", script(first)))
        .on_page_load(|page, _| tell(&page.window()))
        .build()
}

#[cfg(test)]
mod tests {
    use super::{BAR, Told, script};

    #[test]
    fn the_page_is_told_glass_and_the_buttons_out_of_full_screen_only() {
        let windowed = script(Told::default());
        assert!(windowed.contains("'data-glass', true"));
        assert!(windowed.contains("'data-buttons', true"));
        assert!(windowed.contains("'data-full', false"));
        let full = script(Told {
            full: true,
            inactive: true,
            ..Told::default()
        });
        assert!(full.contains("'data-buttons', false"));
        assert!(full.contains("'data-full', true"));
        assert!(full.contains("'data-inactive', true"));
    }

    #[test]
    fn reduce_transparency_and_increase_contrast_are_told() {
        let told = script(Told {
            reduced: true,
            contrast: true,
            ..Told::default()
        });
        assert!(told.contains("'data-reduced', true"));
        assert!(told.contains("'data-contrast', true"));
    }

    #[test]
    fn drag_bar_covers_wide_narrow_and_gate_strips() {
        assert!(BAR.contains(".lx-window #bar"));
        assert!(BAR.contains(".lx-window .lx-title-line"));
        assert!(BAR.contains("[data-window-drag]"));
    }
}
