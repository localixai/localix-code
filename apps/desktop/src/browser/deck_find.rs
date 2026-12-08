//! Find in what the window shows (Find…, Find Next, Find Previous of the Edit menu), through the
//! one find row, told the step to take (`findText`). Under a terminal it lies alone across the
//! foot of its pane, the terminal over it; it says each step back (`Seek`), and the terminal
//! finds in its own text and counts at once. A page of a kind that finds in itself (the chat) has
//! its own row. The window keeps each terminal's query and count while its row is open: a tab
//! shown again shows its row as it was.

use std::collections::HashMap;

use serde_json::{Value, json};

use super::{Deck, Held, Part, Shown};
use crate::browser::strip::{Finding, Key, Seek, Seeking};
use crate::layout::geometry::Rect;
use crate::surface::{Count, FindStep};

/// How tall the find row is (frame.css `.finds`): a terminal's screen gives it the foot of its
/// pane.
const FIND_ROW: f64 = 40.0;

/// What finds in the tab shown.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Finder {
    /// A terminal: the row under it, its own text searched.
    Panel(u32),
    /// A page that finds in itself (the chat): its own find row, over what it shows.
    Own(u32),
}

/// Which finds for what is `shown`: a terminal live in its tab (`panel`: how its view is held,
/// its kind, and whether that kind's page finds in itself), or a page of a kind that does. Not a
/// board, not Settings, not a tab closed or ended.
fn finder(shown: Shown, panel: Option<(Held, &str, bool)>) -> Option<Finder> {
    match shown {
        Shown::Term(id) => match panel {
            Some((Held::Live, "term", _)) => Some(Finder::Panel(id)),
            Some((Held::Live, _, true)) => Some(Finder::Own(id)),
            _ => None,
        },
        Shown::Nothing => None,
    }
}

/// A terminal's find while its row is open: what the row holds, and what was last counted of it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct Sought {
    query: String,
    accent: String,
    counted: Option<(i64, u32)>,
}

impl Sought {
    /// The row's query and accent, as it says them: a new query is not counted yet.
    fn asked(&mut self, query: &str, accent: &str) {
        if self.query != query {
            query.clone_into(&mut self.query);
            self.counted = None;
        }
        accent.clone_into(&mut self.accent);
    }

    /// What a terminal's find counted: the match shown (from 1, none: 0) of how many.
    fn counted(&mut self, count: Count) {
        let at = i64::try_from(count.at).unwrap_or(i64::MAX) - 1;
        self.counted = Some((at, u32::try_from(count.total).unwrap_or(u32::MAX)));
    }

    /// What the row of terminal `tab` is told: it shows alone, across the foot of its pane.
    fn told(&self, tab: Key) -> Value {
        let (at, of) = self.counted.unzip();
        json!({ "tab": tab.name(), "term": true, "query": self.query, "at": at, "of": of })
    }
}

/// A row's step as a terminal takes it, given what the row held before: a query typed, or a step
/// over one other than the row held, is found anew.
fn step_of(step: Seeking, query: &str, sought: &Sought) -> FindStep {
    match step {
        Seeking::Next if sought.query == query => FindStep::Next,
        Seeking::Previous if sought.query == query => FindStep::Previous,
        Seeking::Type | Seeking::Next | Seeking::Previous => FindStep::Needle(query.to_owned()),
    }
}

/// Where a terminal's find row lies in its `pane`: across its foot.
fn row_under(pane: Rect) -> Rect {
    Rect::new(
        pane.x,
        pane.y + pane.height - FIND_ROW,
        pane.width,
        FIND_ROW,
    )
}

/// Each tab's find while its row is open.
pub(super) type Finds = HashMap<Key, Sought>;

impl Deck {
    /// What finds in the tab shown, if anything does.
    fn finder(&self) -> Option<Finder> {
        let panel = match self.shown {
            Shown::Term(id) => self.term(id).map(|open| {
                let kind = Key(id).kind();
                let own = crate::kind::named(kind).is_some_and(|made| made.finds());
                (open.held, kind, own)
            }),
            Shown::Nothing => None,
        };
        finder(self.shown, panel)
    }

    /// Whether what is shown can find: what the menu's Find items are valid for.
    pub(in super::super) fn finds(&self) -> bool {
        self.finder().is_some()
    }

    /// One step of Find in the tab shown, given the keys first (its find row's field takes
    /// them): a terminal's row, or the page's own. Nothing while a menu or a dialog has the
    /// window.
    pub(in super::super) fn find_text(&self, step: Finding) {
        if self.covered() {
            return;
        }
        let view = match self.finder() {
            Some(Finder::Own(id)) => self.term(id).and_then(|open| open.face.page()),
            finder => finder.and(self.nav.as_ref()),
        };
        if let Some(view) = view {
            let _ = view.focus();
            let call = format!("window.findText && findText({})", json!(step.word()));
            let _ = view.evaluate_script(&call);
        }
    }

    /// Where the find row of the terminal shown lies while it is open: across the foot of its
    /// pane (`pane`, else the tabs' `whole` part).
    pub(super) fn term_row(&self, pane: Option<Rect>, whole: Rect) -> Option<Rect> {
        let Some(Finder::Panel(id)) = self.finder() else {
            return None;
        };
        self.finds
            .contains_key(&Key(id))
            .then(|| row_under(pane.unwrap_or(whole)))
    }

    /// How much of terminal `id`'s pane its find row takes from its screen.
    pub(super) fn find_under(&self, id: u32) -> f64 {
        let open = self.finder() == Some(Finder::Panel(id));
        match open && self.finds.contains_key(&Key(id)) {
            true => FIND_ROW,
            false => 0.0,
        }
    }

    /// A step of the find row in the tab shown: its query kept for the tab, the row laid out as
    /// it opens, or the row shut (its marks gone, the keys back in the terminal).
    pub(in super::super) fn seek(&mut self, seek: Seek) {
        let terms: Vec<u32> = self.terms.iter().map(|open| open.id).collect();
        self.finds.retain(|Key(id), _| terms.contains(id));
        match self.finder() {
            Some(Finder::Panel(id)) => self.seek_term(id, seek),
            // Its row and its steps are the page's own: the window keeps nothing of them.
            Some(Finder::Own(_)) | None => return,
        }
        self.tell_find();
    }

    /// A step of the row under terminal `id`: found in its text, which lights its matches in the
    /// system's accent, and counted at once; shut, its marks go and it has the keys again.
    fn seek_term(&mut self, id: u32, seek: Seek) {
        let tab = Key(id);
        let opening = !self.finds.contains_key(&tab);
        let Some(view) = self.term(id).and_then(|open| open.face.term()) else {
            return;
        };
        match seek {
            Seek::Close => {
                view.find(&FindStep::Close);
                self.finds.remove(&tab);
                self.layout();
                if let Some(open) = self.term(id) {
                    open.face.focus();
                }
            }
            Seek::Step {
                step,
                accent,
                query,
            } => {
                let was = self.finds.get(&tab).cloned().unwrap_or_default();
                let count = view.find(&step_of(step, &query, &was));
                let sought = self.finds.entry(tab).or_default();
                sought.asked(&query, &accent);
                sought.counted(count);
                if opening {
                    self.layout();
                }
            }
        }
    }

    /// Terminal `id` drew new output while the row under it is open: the matches in it are
    /// counted, the one shown kept, and the row told the count when it changed. Asked as the
    /// terminal says it changed, never on a clock.
    pub(in super::super) fn recount(&mut self, id: u32) {
        let tab = Key(id);
        if self.finder() != Some(Finder::Panel(id)) || !self.finds.contains_key(&tab) {
            return;
        }
        let Some(view) = self.term(id).and_then(|open| open.face.term()) else {
            return;
        };
        let count = view.find(&FindStep::Again);
        let Some(sought) = self.finds.get_mut(&tab) else {
            return;
        };
        let before = sought.counted;
        sought.counted(count);
        if sought.counted != before {
            self.tell_find();
        }
    }

    /// The find row told the shown terminal's find (its row, or none), as another tab is shown.
    pub(super) fn refind(&self) {
        self.tell_find();
    }

    fn tell_find(&self) {
        let Some(nav) = &self.nav else {
            return;
        };
        let tab = match self.finder() {
            Some(Finder::Panel(id)) => Some(Key(id)),
            Some(Finder::Own(_)) | None => None,
        };
        let state = tab.and_then(|tab| self.finds.get(&tab).map(|sought| sought.told(tab)));
        let told = format!("FS({})", crate::page::json(&state.unwrap_or(Value::Null)));
        self.say((Part::Nav, nav), "find", &told);
    }
}

#[cfg(test)]
#[path = "deck_find_tests.rs"]
mod tests;
