//! What the window tells the page (docs/ui.md "What the pages are told"): it has glass and the
//! system's buttons over its bar (`data-glass`, `data-buttons`, the buttons only out of full
//! screen), Reduce Transparency (`data-reduced`) and Increase Contrast (`data-contrast`), which
//! WebKit does not tell a page, full screen (`data-full`), and another window key
//! (`data-inactive`). Told before the page draws (an init script), as it loads, and again on every
//! change of focus, size or the system's accessibility settings (`tell_all`), read anew each time,
//! so one changed in System Settings is seen in the window behind it at once. While the fingers push
//! the trackpad over a window its page is told so (`data-trackpad`), since WebKit gives a page the
//! same wheel turns for the fingers and for the glide after them. A press on the bar's
//! empty part moves the window, and two zoom it, as a title bar's do.

use std::collections::HashMap;
use std::sync::Mutex;

use objc2_app_kit::NSWorkspace;
use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Manager, RunEvent, Window, WindowEvent, Wry};

use super::keeper::held;

/// The window's state as the page is told it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub(super) struct Told {
    pub(super) reduced: bool,
    pub(super) contrast: bool,
    pub(super) full: bool,
    pub(super) inactive: bool,
}

/// What each window's page was last told, by the window's label: a resize says the same again and
/// again, and only a change is told.
#[derive(Default)]
struct Last(Mutex<HashMap<String, Told>>);

impl Last {
    /// Whether `told` is news to the page in window `label`, which is told it then.
    fn news(&self, label: &str, told: Told) -> bool {
        held(&self.0).insert(label.to_owned(), told) != Some(told)
    }

    /// The page in window `label` is another now, or the window is gone.
    fn forget(&self, label: &str) {
        held(&self.0).remove(label);
    }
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

/// A press on a title bar or drag strip's empty ground (none of its controls; what the strip itself
/// lies in, the drawer, is no control of it) moves the window; two zoom it.
const BAR: &str = "(() => { const bare = (e) => { if (e.button !== 0 || !(e.target instanceof Element)) return false; \
  const bar = e.target.closest('.lx-window #bar, .lx-window .lx-title-line, [data-window-drag]'); \
  const control = e.target.closest('button, a, input, select, [role]'); \
  return bar !== null && (control === null || !bar.contains(control)); }; \
  const call = (name) => window.__TAURI_INTERNALS__?.invoke('plugin:window|' + name); \
  document.addEventListener('mousedown', (e) => { if (bare(e) && e.detail === 1) call('start_dragging'); }); \
  document.addEventListener('dblclick', (e) => { if (bare(e)) call('internal_toggle_maximize'); }); })();";

/// What the page is told of the fingers on the trackpad.
fn fingers(down: bool) -> String {
    let said = if down { "down" } else { "up" };
    format!("document.documentElement?.setAttribute('data-trackpad', '{said}');")
}

/// Tells the page of the window whose `NSWindow` stands at `address` that the fingers came down on
/// the trackpad over it, or lifted.
pub(super) fn tell_fingers(app: &AppHandle, address: usize, down: bool) {
    let scrolled = app.webview_windows().into_values().find(|page| {
        page.ns_window()
            .is_ok_and(|window| window.addr() == address)
    });
    if let Some(Err(error)) = scrolled.map(|page| page.eval(fingers(down))) {
        eprintln!("the page was not told of the fingers on the trackpad: {error}");
    }
}

/// Whether `event` may change what the page is told.
pub(super) fn changes(event: &WindowEvent) -> bool {
    matches!(event, WindowEvent::Focused(_) | WindowEvent::Resized(_))
}

/// The state of `window` now.
fn now(window: &Window) -> Told {
    let (reduced, contrast) = system();
    Told {
        reduced,
        contrast,
        full: window.is_fullscreen().unwrap_or(false),
        // The card over other apps is never dimmed: it is what the person looks at, whoever has the keys.
        inactive: window.label() != crate::spot::CARD && !window.is_focused().unwrap_or(true),
    }
}

/// Tells the page in `window` its state now, where it is not what the page was last told.
pub(super) fn tell(window: &Window) {
    let told = now(window);
    if !window.state::<Last>().news(window.label(), told) {
        return;
    }
    let page = window.app_handle().get_webview_window(window.label());
    if let Some(Err(error)) = page.map(|page| page.eval(script(told))) {
        eprintln!("the page was not told the window's state: {error}");
    }
}

/// Tells every window's page its state now: a setting of the whole system changed.
pub(super) fn tell_all(app: &AppHandle) {
    for page in app.webview_windows().values() {
        tell(&page.as_ref().window());
    }
}

/// The plugin that tells the page before it draws and, always, as it loads, and moves the window by its bar.
pub(super) fn plugin() -> TauriPlugin<Wry> {
    let (reduced, contrast) = system();
    let first = Told {
        reduced,
        contrast,
        ..Told::default()
    };
    tauri::plugin::Builder::<Wry>::new("localix-window")
        .js_init_script(format!("{}\n{BAR}", script(first)))
        .setup(|app, _| {
            app.manage(Last::default());
            Ok(())
        })
        .on_page_load(|page, _| {
            page.state::<Last>().forget(page.window().label());
            tell(&page.window());
        })
        .on_event(|app, event| {
            if let RunEvent::WindowEvent {
                label,
                event: WindowEvent::Destroyed,
                ..
            } = event
            {
                app.state::<Last>().forget(label);
            }
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::{BAR, Last, Told, fingers, script};

    #[test]
    fn a_window_is_told_only_what_changed_and_all_of_it_once_its_page_is_another() {
        let (last, full) = (
            Last::default(),
            Told {
                full: true,
                ..Told::default()
            },
        );
        assert!(last.news("main", Told::default()));
        assert!(!last.news("main", Told::default()), "said already");
        assert!(last.news("w2", Told::default()), "each window its own");
        assert!(last.news("main", full));
        assert!(last.news("main", Told::default()), "back again is news");
        last.forget("main");
        assert!(last.news("main", Told::default()), "a page loaded anew");
        assert!(!last.news("w2", Told::default()));
    }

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
    fn the_fingers_on_the_trackpad_are_told_as_a_state() {
        assert!(fingers(true).contains("'data-trackpad', 'down'"));
        assert!(fingers(false).contains("'data-trackpad', 'up'"));
    }

    #[test]
    fn drag_bar_covers_wide_narrow_and_gate_strips() {
        assert!(BAR.contains(".lx-window #bar"));
        assert!(BAR.contains(".lx-window .lx-title-line"));
        assert!(BAR.contains("[data-window-drag]"));
        assert!(BAR.contains("!bar.contains(control)"));
    }
}
