//! Each window's place and size kept between launches, as the desktop app keeps its window's
//! (`apps/desktop/src/browser/placement.rs`): by the window's name (`main`, `w2`…), in points from
//! the first screen's top left, in a file of the app's own (`window.json` in its data folder),
//! written whole when a window goes behind another, is put away or closed, and as the app ends.
//! A window opens where it was left when enough of that is still on a screen (its bar to take
//! hold of and some of its page), no larger than that screen; else where it would have opened.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewWindow, Wry};

/// A window's frame, or a screen's room for windows (the menu bar and the Dock left out).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub(super) struct Rect {
    pub(super) x: f64,
    pub(super) y: f64,
    pub(super) width: f64,
    pub(super) height: f64,
}

/// What the last launches left: each window's frame by its name.
pub(super) type Kept = BTreeMap<String, Rect>;

/// The smallest a window is made (`tauri.macos.conf.json`'s least size).
const LEAST: (f64, f64) = (360.0, 480.0);

/// How much of a kept frame must lie on a screen for the window to be in reach there.
const REACH: (f64, f64) = (160.0, 80.0);

impl Rect {
    fn whole(&self) -> bool {
        [self.x, self.y, self.width, self.height]
            .iter()
            .all(|part| part.is_finite())
            && self.width > 0.0
            && self.height > 0.0
    }

    /// How much of `self` lies on `area`, each way.
    fn shared(&self, area: &Rect) -> (f64, f64) {
        let along = |from: f64, len: f64, start: f64, room: f64| {
            ((from + len).min(start + room) - from.max(start)).max(0.0)
        };
        (
            along(self.x, self.width, area.x, area.width),
            along(self.y, self.height, area.y, area.height),
        )
    }
}

/// What a file's text holds; nothing where it does not read, and no frame that is not whole.
pub(super) fn read(text: &str) -> Kept {
    let kept: Kept = serde_json::from_str(text).unwrap_or_default();
    kept.into_iter().filter(|(_, rect)| rect.whole()).collect()
}

/// Where a window kept at `kept` opens on the screens `areas`: as it was left where enough of it
/// is on the screen it mostly lies on, no larger than that screen (moved to its corner when it
/// no longer fits); none when it is out of reach, so the window opens where it would have.
pub(super) fn placed(areas: &[Rect], kept: Rect) -> Option<Rect> {
    let on = |area: &&Rect| {
        let (width, height) = kept.shared(area);
        width * height
    };
    let area = areas.iter().max_by(|a, b| on(a).total_cmp(&on(b)))?;
    let (width, height) = kept.shared(area);
    if width < REACH.0.min(kept.width) || height < REACH.1.min(kept.height) {
        return None;
    }
    let fits = kept.width <= area.width && kept.height <= area.height;
    Some(Rect {
        x: if fits { kept.x } else { area.x },
        y: if fits { kept.y } else { area.y },
        width: kept.width.min(area.width).max(LEAST.0),
        height: kept.height.min(area.height).max(LEAST.1),
    })
}

/// The file the frames lie in; none where the app has no data folder.
fn file(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join("window.json"))
}

fn recalled_from(file: &Path) -> Kept {
    std::fs::read_to_string(file)
        .map(|text| read(&text))
        .unwrap_or_default()
}

/// `kept` written to `file` whole: a new file moved over the old, so a crash leaves one or the other.
fn write(file: &Path, kept: &Kept) -> Result<(), String> {
    let text = serde_json::to_string_pretty(kept).map_err(|why| why.to_string())?;
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|why| format!("{}: {why}", dir.display()))?;
    }
    let new = file.with_extension("json.new");
    std::fs::write(&new, text + "\n").map_err(|why| format!("{}: {why}", new.display()))?;
    std::fs::rename(&new, file).map_err(|why| format!("{}: {why}", file.display()))
}

/// The screens' rooms for windows, in points.
fn areas(app: &AppHandle) -> Vec<Rect> {
    let monitors = app.available_monitors().unwrap_or_default();
    monitors
        .iter()
        .map(|monitor| {
            let scale = monitor.scale_factor();
            let room = monitor.work_area();
            let at = room.position.to_logical::<f64>(scale);
            let size = room.size.to_logical::<f64>(scale);
            Rect {
                x: at.x,
                y: at.y,
                width: size.width,
                height: size.height,
            }
        })
        .collect()
}

/// The window's frame as it is now, in points; none while it is out of sight or reports none.
fn frame(window: &WebviewWindow) -> Option<Rect> {
    if !window.is_visible().unwrap_or(false) || window.is_fullscreen().unwrap_or(false) {
        return None;
    }
    let scale = window.scale_factor().ok()?;
    let at = window.outer_position().ok()?.to_logical::<f64>(scale);
    let size = window.inner_size().ok()?.to_logical::<f64>(scale);
    let rect = Rect {
        x: at.x,
        y: at.y,
        width: size.width,
        height: size.height,
    };
    rect.whole().then_some(rect)
}

/// The windows' frames as they are now kept, written when they differ from what the file holds.
pub(super) fn keep(app: &AppHandle, windows: &[WebviewWindow]) {
    let Some(file) = file(app) else { return };
    let mut kept = recalled_from(&file);
    let before = kept.clone();
    for window in windows {
        if let Some(rect) = frame(window) {
            kept.insert(window.label().to_owned(), rect);
        }
    }
    if kept != before
        && let Err(why) = write(&file, &kept)
    {
        eprintln!("Localix Code: the windows' places were not kept: {why}");
    }
}

/// Every window's frame kept, as the app ends.
pub(super) fn keep_all(app: &AppHandle) {
    let windows: Vec<WebviewWindow> = app.webview_windows().into_values().collect();
    keep(app, &windows);
}

/// Where the window named `name` opens, if it was left somewhere still in reach.
pub(super) fn recalled(app: &AppHandle, name: &str) -> Option<Rect> {
    let kept = *recalled_from(&file(app)?).get(name)?;
    placed(&areas(app), kept)
}

/// The window put where it was left, if it was left somewhere still in reach.
pub(super) fn restore(window: &WebviewWindow<Wry>) {
    let Some(rect) = recalled(window.app_handle(), window.label()) else {
        return;
    };
    let moved = window
        .set_size(LogicalSize::new(rect.width, rect.height))
        .and_then(|()| window.set_position(LogicalPosition::new(rect.x, rect.y)));
    if let Err(why) = moved {
        eprintln!("Localix Code: the window was not put where it was left: {why}");
    }
}

#[cfg(test)]
#[path = "placement_tests.rs"]
mod tests;
