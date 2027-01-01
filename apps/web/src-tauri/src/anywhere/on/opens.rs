//! How the window opens: over the app in front, as the person asks for it or by itself, over one they ask back, and over one that is
//! opened for them by its name.

use std::sync::Arc;

use localix_desk::Desk;
use serde::Serialize;
use serde_json::{Value, json};
use tauri::Manager as _;

use super::super::now::{Now, Told};
use super::super::place::Rect;
use super::super::{Anywhere, tell};
use super::{On, does};

/// Where the person is, for the page.
#[derive(Clone, Serialize)]
struct Opened {
    desk: u64,
    from: Option<u64>,
    /// The person asked for it.
    asked: bool,
    look: Value,
    now: Told,
}

/// An app that is being opened by its name.
pub(in crate::anywhere) struct Going {
    /// What its window is worked in by.
    pub(in crate::anywhere) desk: u64,
    pub(in crate::anywhere) held: Arc<dyn Desk>,
    /// What this window was open over.
    from: Option<u64>,
    /// Which time the app has the keys for it; none, it comes in front of nothing.
    time: Option<u64>,
}

impl On {
    /// The window that `desk` is of comes in front, and this one opens over it, or, where that is closed by now, over what is
    /// in front: a talk outlives the window it was begun in.
    pub(in crate::anywhere) fn bring(&mut self, desk: u64) {
        let Some(held) = self.desk(desk) else { return };
        let app = self.app.clone();
        let told = move |came: Result<Value, String>| {
            app.state::<Anywhere>().with(|on| {
                if came.is_ok() {
                    // The system may tell of it only after this.
                    on.sight.other();
                }
                on.open(Some(desk), true);
            });
        };
        held.ask("front", json!({}), Box::new(told));
    }

    /// Looks where the person is, and opens over it. `from`: the desk whose talk it is opened with. Not `asked`, it leaves an
    /// open window as it is, and says nothing to the person where it cannot open. Over Localix Code itself it never does: that is not even
    /// looked at.
    pub(in crate::anywhere) fn open(&mut self, from: Option<u64>, asked: bool) {
        let may = if asked {
            self.sight.asked()
        } else {
            self.sight.unasked(from)
        };
        if !may {
            return;
        }
        let turn = if asked {
            self.leave(self.turns.front(), true);
            self.turns.asked()
        } else {
            // One that says why it could not open is over nothing, and in sight.
            let Some(turn) = self.turns.unasked().filter(|_| !self.stands) else {
                return self.settles(from);
            };
            turn
        };
        let Some(desk) = (self.system.desk)() else {
            self.fails(asked, "silent");
            return self.settles(from);
        };
        if !desk.allowed().reads {
            self.fails(asked, "reads");
            return self.settles(from);
        }
        let desk: Arc<dyn Desk> = desk.into();
        self.desks.insert(turn, Arc::clone(&desk));
        let app = self.app.clone();
        let told = move |look: Result<Value, String>| {
            let state = app.state::<Anywhere>();
            let now = state.open_now();
            state.with(|on| {
                on.looked(turn, (from, asked), look, &now);
                on.settles(from);
            });
        };
        desk.ask("look", json!({ "quiet": !asked }), Box::new(told));
    }

    fn looked(
        &mut self,
        desk: u64,
        (from, asked): (Option<u64>, bool),
        look: Result<Value, String>,
        now: &Now,
    ) {
        let is = if asked {
            self.turns.is_front(desk)
        } else {
            self.turns.came(desk)
        };
        if !is {
            // The person has gone on by then, and its page never heard of it.
            return self.release(desk);
        }
        let look = match look {
            Ok(look) => look,
            Err(why) if why == "closed" => return self.fails(asked, "closed"),
            Err(_) => return self.fails(asked, "silent"),
        };
        self.stands_at(place(&look["place"]), asked);
        let opened = Opened {
            desk,
            from,
            asked,
            look,
            now: now.told(&self.folder),
        };
        tell(&self.app, "anywhere://opened", opened);
    }

    /// It cannot open. Who asked for it is told why; a window that nobody called stays folded as it was, and its page alone is
    /// told: a call may have been on its way into it.
    fn fails(&mut self, asked: bool, why: &'static str) {
        // Said, and over: nothing is worked in from here.
        if let Some(desk) = self.turns.front() {
            self.release(desk);
        }
        self.turns.leaves();
        if asked {
            // One that opened by its app's name says so where it is, with the keys where it had them: one that opened by itself
            // takes none.
            if !self.stands {
                self.stands_at(None, true);
            }
            tell(&self.app, "anywhere://refused", json!({ "why": why }));
        } else {
            tell(&self.app, "anywhere://unopened", ());
        }
    }

    /// The window opened by its app's name, and the app does not answer after all.
    pub(in crate::anywhere) fn silent(&mut self, desk: u64) {
        if self.turns.is_front(desk) {
            self.fails(true, "silent");
        }
    }

    /// An app is about to be opened. Unless `quiet`, it comes in front of the one that is worked in, and has the keys meanwhile.
    /// None, where no app can be reached.
    pub(in crate::anywhere) fn goes(&mut self, quiet: bool) -> Option<Going> {
        let held: Arc<dyn Desk> = (self.system.desk)()?.into();
        let over = self.system.over;
        does(&self.app, move || over.goes(true));
        let desk = self.turns.next();
        if !quiet {
            self.sight.brings(desk);
        }
        Some(Going {
            desk,
            held,
            from: self.turns.front(),
            time: (!quiet).then(|| self.aside()),
        })
    }

    /// It was, or was not: the window goes on over it, if it is where it was, and has its place and its keys again.
    pub(in crate::anywhere) fn went(&mut self, going: Going, came: &Result<Value, String>) {
        let over = self.system.over;
        does(&self.app, move || over.goes(false));
        if came.is_ok() {
            self.brought(going.desk);
        } else {
            self.settles(Some(going.desk));
        }
        if let Ok(look) = came {
            self.desks.insert(going.desk, going.held);
            if going.time.is_some()
                && self.turns.goes_on(going.from, going.desk)
                && let Some(place) = place(&look["place"])
            {
                self.is_at(place);
            }
        }
        if let Some(time) = going.time {
            self.returns(time);
        }
    }
}

/// A place as the desk tells it; none, it does not.
fn place(at: &Value) -> Option<Rect> {
    let of = |name: &str| at.get(name).and_then(Value::as_f64);
    Some(Rect {
        x: of("x")?,
        y: of("y")?,
        width: of("width")?,
        height: of("height")?,
    })
}
