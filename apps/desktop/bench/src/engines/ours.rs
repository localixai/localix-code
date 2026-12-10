//! The core every terminal of localix-code runs on: localixd's (`localixd_vt::Ghostty`, libghostty-vt),
//! fed as the daemon feeds it; and the same with a viewer's frame (`View::frame`) taken after every
//! read, which is what the daemon pays each time it wakes before anything is sent: the rows that
//! changed, copied out of the core's render state.

use daemon_contracts::time::Now;
use daemon_vt::{Engine as _, Frame, Ghostty, View as _};

use crate::{COLUMNS, Engine, ROWS, Screen};

/// A blank core of the bench's size, with the daemon's own history.
fn core() -> Ghostty {
    match Ghostty::new(ROWS, COLUMNS) {
        Ok(core) => core,
        Err(refused) => panic!("{refused}"),
    }
}

/// The core's screen, its cursor counted from 0 as every engine's is.
fn screen_of(core: &Ghostty) -> Screen {
    let (row, column) = core.cursor();
    let cursor = (row.saturating_sub(1), column.saturating_sub(1));
    Screen::new(cursor, core.text().lines().map(str::to_string))
}

pub struct Ours {
    core: Ghostty,
}

impl Ours {
    pub fn new() -> Self {
        Self { core: core() }
    }
}

impl Engine for Ours {
    fn feed(&mut self, bytes: &[u8]) {
        self.core.feed(bytes, Now::from_millis(0));
    }

    fn screen(&self) -> Screen {
        screen_of(&self.core)
    }
}

pub struct Framed {
    core: Ghostty,
    view: <Ghostty as daemon_vt::Engine>::View,
    frame: Frame,
}

impl Framed {
    pub fn new() -> Self {
        let core = core();
        let view = match core.view() {
            Ok(view) => view,
            Err(refused) => panic!("{refused}"),
        };
        Self {
            core,
            view,
            frame: Frame::default(),
        }
    }
}

impl Engine for Framed {
    fn feed(&mut self, bytes: &[u8]) {
        self.core.feed(bytes, Now::from_millis(0));
        self.view.frame(&self.core, &mut self.frame, false);
    }

    fn screen(&self) -> Screen {
        screen_of(&self.core)
    }
}
