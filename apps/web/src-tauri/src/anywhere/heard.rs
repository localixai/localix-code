//! What the window hears of the person, and who is told of it.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::json;
use tauri::{AppHandle, Manager as _};

use super::on::On;
use super::{Anywhere, Heard, later, tell};

/// What the window hears of the person comes to its page, and to `keys`, which says whether it has them.
pub(super) fn hears(app: &AppHandle, keys: &Arc<AtomicBool>) -> Box<dyn Fn(Heard) + Send + Sync> {
    let (app, keys) = (app.clone(), Arc::clone(keys));
    Box::new(move |heard| match heard {
        Heard::Away => {
            keys.store(false, Ordering::Relaxed);
            tell(&app, "anywhere://closed", ());
        }
        Heard::Came => keys.store(true, Ordering::Relaxed),
        Heard::Went => keys.store(false, Ordering::Relaxed),
        Heard::Points(at) => {
            let at = at.map(|(x, y)| json!({ "x": x, "y": y }));
            tell(&app, "anywhere://points", json!({ "at": at }));
        }
        Heard::Moved(at) => {
            app.state::<Anywhere>().with(|on| on.moved(at));
        }
        Heard::Slides(from, to) => {
            app.state::<Anywhere>().with(|on| on.slides(from, to));
        }
        Heard::Slid => {
            app.state::<Anywhere>().with(On::slid);
        }
        // The system may say so while the window is worked on.
        Heard::Landed => later(&app, None, On::landed),
        // That app may have come in front by the very click: the system tells of it first.
        Heard::Touched => later(&app, None, |on| on.touched()),
    })
}
