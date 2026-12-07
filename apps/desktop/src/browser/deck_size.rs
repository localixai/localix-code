//! The window's minimum size, the sidebar width it can afford, and whether the shown session's
//! documents and chat stand side by side or are one pane (docs/windows.md, "A narrow window").
//! As the window narrows, the side gives way first (to its rail), then the documents and the
//! chat down to their leasts, then the two become one pane with one row of tabs.

use std::sync::atomic::Ordering;

use super::super::host::Shared;
use super::super::split;
use super::super::strip::{RAIL, SIDE_MIN, side_held, side_widest};
use super::Deck;

impl Deck {
    /// The window's width, in points.
    fn window_width(&self) -> f64 {
        let native = &self.frame.native;
        native
            .inner_size()
            .to_logical::<f64>(native.scale_factor())
            .width
    }

    /// Whether the shown session's documents and chat are one pane (`fit`).
    pub(in super::super) fn merged(&self) -> bool {
        self.merged.load(Ordering::Relaxed)
    }

    /// The room the shown tab needs beside the side: its documents beside its chat (split.rs
    /// `beside_chat`) whether or not they are merged now, else what its chat needs alone.
    fn room(&self) -> Option<f64> {
        (self.tree_whole().as_ref())
            .and_then(split::beside_chat)
            .or_else(|| self.chat_room())
    }

    /// The shown session's documents and chat merged into one pane, or parted again, by the
    /// window's width beside the rail (split.rs `merged`); each tab's rows read again when it
    /// changes. Whether it changed: the caller then draws the window anew, rows and side too.
    pub(in super::super) fn fit(&self) -> bool {
        let rail = self.side.as_ref().map_or(0.0, |_| RAIL);
        let need = self.tree_whole().as_ref().and_then(split::beside_chat);
        let was = self.merged();
        let now = split::merged(was, self.window_width() - rail, need);
        if now == was {
            return false;
        }
        self.merged.store(now, Ordering::Relaxed);
        self.restack();
        true
    }

    /// How wide the side is in this window: the width it keeps, held to the widest it may be
    /// here (half the window, never under `SIDE_MIN`), so a window narrower than the one the
    /// width was set in still has room for its pages. Its rail is as narrow as it is.
    pub(in super::super) fn side_wide(&self) -> f64 {
        let window = self.window_width();
        let wanted = self.side_now.min(side_widest(Some(window)));
        self.room().map_or(wanted, |room| {
            if window - room < SIDE_MIN {
                RAIL
            } else {
                wanted.min(window - room)
            }
        })
    }

    /// An explicit request to open the automatically narrowed sidebar makes room for it.
    pub(super) fn reveal_side(&self) {
        let Some(room) = self.room() else { return };
        let native = &self.frame.native;
        let mut size = native.inner_size().to_logical::<f64>(native.scale_factor());
        if self.side.is_some() && size.width < room + SIDE_MIN {
            size.width = room + SIDE_MIN;
            native.set_inner_size(size);
        }
    }

    /// Keep the native resize handle from squeezing a visible chat below its minimum. Where the
    /// session's documents and chat can become one pane, that pane is the least: the window may
    /// narrow past the width that merges them (`fit`), never past the chat alone.
    pub(super) fn size_limits(&self) {
        if self.strip.is_some() {
            let mut minimum = super::super::placement::LEAST;
            let mergeable = (self.tree_whole().as_ref())
                .and_then(split::beside_chat)
                .is_some();
            let room = match mergeable {
                true => Some(split::CHAT_LEAST),
                false => self.chat_room(),
            };
            if let Some(room) = room {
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
