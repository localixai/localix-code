//! The card over other apps on the Mac (`crate::anywhere`): a panel of the system's own that has the keys while the app
//! under it stays in front (`localix_macos::card`).

use localix_macos::card::{self, Frame, Keys, Told};
use tauri::WebviewWindow;

use super::wing;
use crate::anywhere::{Heard, Manner, Over, Rect, System};

/// What the Mac gives to write in any app.
pub(super) const SYSTEM: System = System {
    desk: localix_desk::desk,
    over: &Panel,
    front: localix_macos::apps::is_front,
    home: wing::home,
    folds: wing::folds,
    voices: wing::voices,
};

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

impl Over for Panel {
    fn stand(&self, window: &WebviewWindow, heard: Box<dyn Fn(Heard) + Send + Sync>) -> bool {
        let told = move |told| {
            heard(match told {
                Told::Away => Heard::Away,
                Told::Came => Heard::Came,
                Told::Went => Heard::Went,
                Told::Touched => Heard::Touched,
                Told::Pointed(is) => Heard::Pointed(is),
                Told::Moved(Frame {
                    x,
                    y,
                    width,
                    height,
                }) => Heard::Moved(Rect {
                    x,
                    y,
                    width,
                    height,
                }),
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
            Manner::Aside => Keys::Lent,
            Manner::Corner => Keys::Never,
            Manner::Quiet => Keys::Quiet,
        };
        card::show(frame(at), has, from.map(frame));
    }

    fn lands(&self, at: Option<Rect>) {
        card::lands(at.map(frame));
    }

    fn goes(&self, is: bool) {
        card::goes(is);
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
