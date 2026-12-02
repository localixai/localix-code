//! The window's minimum size and the sidebar width it can afford.

use super::super::host::Shared;
use super::super::strip::{RAIL, SIDE_MIN, side_held, side_widest};
use super::Deck;

impl Deck {
    /// How wide the side is in this window: the width it keeps, held to the widest it may be
    /// here (half the window, never under `SIDE_MIN`), so a window narrower than the one the
    /// width was set in still has room for its pages. Its rail is as narrow as it is.
    pub(in super::super) fn side_wide(&self) -> f64 {
        let native = &self.frame.native;
        let window = native
            .inner_size()
            .to_logical::<f64>(native.scale_factor())
            .width;
        let wanted = self.side_now.min(side_widest(Some(window)));
        self.chat_room().map_or(wanted, |room| {
            if window - room < SIDE_MIN {
                RAIL
            } else {
                wanted.min(window - room)
            }
        })
    }

    /// An explicit request to open the automatically narrowed sidebar makes room for it.
    pub(super) fn reveal_side(&self) {
        let Some(room) = self.chat_room() else { return };
        let native = &self.frame.native;
        let mut size = native.inner_size().to_logical::<f64>(native.scale_factor());
        if self.side.is_some() && size.width < room + SIDE_MIN {
            size.width = room + SIDE_MIN;
            native.set_inner_size(size);
        }
    }

    /// Keep the native resize handle from squeezing a visible chat below its minimum.
    pub(super) fn size_limits(&self) {
        if self.strip.is_some() {
            let mut minimum = super::super::placement::LEAST;
            if let Some(room) = self.chat_room() {
                let native = &self.frame.native;
                let max = native.current_monitor().map_or(f64::INFINITY, |monitor| {
                    monitor
                        .size()
                        .to_logical::<f64>(native.scale_factor())
                        .width
                });
                let rail = self.side.as_ref().map_or(0.0, |_| RAIL);
                minimum.width = minimum.width.max((room + rail).min(max));
                minimum.height = 320.0;
            }
            let mut last = crate::lock(&self.minimum);
            if *last != minimum {
                *last = minimum;
                drop(last);
                self.frame.native.set_min_inner_size(Some(minimum));
            }
        }
    }

    /// The side open or shut, as the person asked, in one step: the side and the tabs beside it
    /// laid out together, so nothing on the way is drawn at a width it does not keep.
    pub(in super::super) fn slide_side(&mut self, shared: &Shared) {
        if self.side.is_none() {
            return;
        }
        if self.side_open && self.side_wide() == RAIL {
            self.reveal_side();
            return;
        }
        self.side_open = !self.side_open;
        crate::lock(&shared.kept).side = Some(self.side_open);
        self.side_now = if self.side_open {
            self.side_width
        } else {
            RAIL
        };
        if self.side_open && self.side_wide() == RAIL {
            self.reveal_side();
        }
        self.refresh(shared);
    }

    /// The person drags the side's edge to `width` points: the side and the pages beside it
    /// follow at once, held between `SIDE_MIN` and `SIDE_MAX` (and half the window); let go
    /// (`done`), the width is kept for the next window.
    pub(in super::super) fn size_side(&mut self, width: f64, done: bool, shared: &Shared) {
        if self.side.is_none() || !self.side_open {
            return;
        }
        let native = &self.frame.native;
        let window = native
            .inner_size()
            .to_logical::<f64>(native.scale_factor())
            .width;
        let width = side_held(width, Some(window)).round();
        let moved = (width - self.side_width).abs() >= 0.5 || (width - self.side_now).abs() >= 0.5;
        self.side_width = width;
        self.side_now = width;
        if moved {
            self.layout();
        }
        if done {
            crate::lock(&shared.kept).side_width = Some(width);
            self.refresh(shared);
        }
    }
}
