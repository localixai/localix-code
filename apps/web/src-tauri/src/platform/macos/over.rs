//! The card over other apps on the Mac (`crate::anywhere`): a panel of the system's own that has the keys while the app
//! under it stays in front (`localix_macos::card`).

use localix_macos::apps::{self, Named};
use localix_macos::card::{self, Frame, Keys, Told};
use tauri::WebviewWindow;

use super::wing;
use crate::anywhere::{Heard, Manner, Over, Rect, System, Theirs};

/// What the Mac gives for a window over any app.
pub(super) const SYSTEM: System = System {
    over: &Panel,
    is_front: apps::is_front,
    front,
    bring,
    icon,
    home: wing::home,
    folds: wing::folds,
    voices: wing::voices,
};

/// The app in front, and where its window stands.
fn front() -> Option<(Theirs, Option<Rect>)> {
    let (Named { id, name }, at) = apps::front()?;
    Some((Theirs { id, name }, at.map(rect)))
}

fn bring(app: &Theirs, then: Box<dyn FnOnce()>) {
    apps::bring(&app.id, then);
}

fn icon(app: &Theirs) -> Option<Vec<u8>> {
    localix_macos::icons::of(&app.id)
}

struct Panel;

const fn frame(at: Rect) -> Frame {
    let Rect {
        x,
        y,
        width,
        height,
    } = at;
    Frame {
        x,
        y,
        width,
        height,
    }
}

const fn rect(at: Frame) -> Rect {
    let Frame {
        x,
        y,
        width,
        height,
    } = at;
    Rect {
        x,
        y,
        width,
        height,
    }
}

impl Over for Panel {
    fn stand(&self, window: &WebviewWindow, heard: Box<dyn Fn(Heard) + Send + Sync>) -> bool {
        let told = move |told| {
            heard(match told {
                Told::Away => Heard::Away,
                Told::Came => Heard::Came,
                Told::Went => Heard::Went,
                Told::Touched => Heard::Touched,
                Told::Points(at) => Heard::Points(at),
                Told::Slides(from, to) => Heard::Slides(from, to),
                Told::Slid => Heard::Slid,
                Told::Moved(at) => Heard::Moved(rect(at)),
                Told::Landed => Heard::Landed,
            });
        };
        window
            .ns_window()
            .is_ok_and(|window| card::stand(window.addr(), Box::new(told)))
    }

    fn show(&self, at: Rect, manner: Manner, from: Option<Rect>) {
        let has = match manner {
            Manner::Takes => Keys::Taken,
            Manner::Stays => Keys::Left,
            Manner::Gives => Keys::Given,
            Manner::Folded => Keys::Never,
            Manner::Quiet => Keys::Quiet,
        };
        card::show(frame(at), has, from.map(frame));
    }

    fn fades(&self) {
        card::fades();
    }

    fn lands(&self, at: Option<Rect>) {
        card::lands(at.map(frame));
    }

    fn parts(&self, drawn: Vec<Rect>) {
        card::parts(drawn.into_iter().map(frame).collect());
    }

    fn drag(&self) {
        card::drag();
    }

    fn hide(&self) {
        card::hide();
    }

    fn gone(&self) {
        card::gone();
    }

    fn look(&self, light: Option<bool>) {
        card::appear(light);
    }
}
