//! Settings in a work session: the window's own Settings (`s1`) is of no project and its values
//! are the whole app's, yet it opens in the session the person is in, as a document of its
//! centre's stack, so the side lists sessions alone and the session stays where it was. The
//! layout never hears of it (it keeps no pane the app does not own): the window puts it into its
//! copy of that session's tab each time the layout tells it (`put`), until Settings closes.

use std::sync::Mutex;

use super::strip::Key;
use super::{Arranged, Arranging};

/// Settings' key.
const KEY: &str = "s1";

/// Where Settings is: the window, the project and a pane of the session it opened in.
static IN: Mutex<Option<Place>> = Mutex::new(None);

/// A session Settings is in, by the window, its project's key, the pane it was opened from and
/// the session's number once it is known.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Place {
    pub(super) window: i64,
    pub(super) group: String,
    pub(super) pane: String,
    pub(super) session: Option<i64>,
}

/// Settings put again into the session it is in, in the window's copy of that project's tabs
/// as the layout told it now; out of every session when that one is gone.
pub(super) fn kept(
    arranged: &mut std::collections::HashMap<(i64, String), std::sync::Arc<Arranged>>,
) {
    let Some(mut place) = place() else {
        return;
    };
    let tabs = arranged.get_mut(&(place.window, place.group.clone()));
    match tabs.and_then(|tabs| put(std::sync::Arc::make_mut(tabs), &place.pane, place.session)) {
        Some(session) => {
            place.session = Some(session);
            opened(place);
        }
        None => closed(),
    }
}

/// Settings opens in the session of `place`, which is where it is from now.
pub(super) fn opened(place: Place) {
    *crate::lock(&IN) = Some(place);
}

/// Settings closed: it is in no session.
pub(super) fn closed() {
    *crate::lock(&IN) = None;
}

/// The session Settings is in, if it is open in one.
pub(super) fn place() -> Option<Place> {
    crate::lock(&IN).clone()
}

/// Settings put into the session of pane `pane` of `arranged` (the window's copy of one
/// project's tabs): the last of its centre's stack, the one in sight unchanged, made a stack
/// beside the panes when the session has none. The session it is in, by its number, which
/// keeps it there once that pane is gone; none when no session holds it.
pub(super) fn put(arranged: &mut Arranged, pane: &str, session: Option<i64>) -> Option<i64> {
    let holds = |tab: &&mut Arranging| {
        session.is_some_and(|session| tab.work == Some(session))
            || tab.all.iter().any(|one| one == pane)
    };
    let tab = arranged.tabs.iter_mut().find(holds)?;
    let session = tab.work;
    put_in(tab);
    Some(session.unwrap_or_default())
}

fn put_in(tab: &mut Arranging) {
    if tab.all.iter().any(|one| one == KEY) {
        return;
    }
    let shown = tab.tree.doc();
    // Left of the session's chat on the right, never past it (the chat stays last).
    let chat = |pane: &String| Key::parse(pane).is_some_and(super::session::chat);
    tab.tree.stack_left_of(KEY.to_string(), chat);
    if let Some(shown) = shown {
        tab.tree.show(&shown);
    }
    tab.docs.push(KEY.to_string());
    tab.all.push(KEY.to_string());
}

/// Settings taken out of every tab of `arranged`.
pub(super) fn take(arranged: &mut Arranged) {
    for tab in &mut arranged.tabs {
        take_from(tab);
    }
}

fn take_from(tab: &mut Arranging) {
    if !tab.all.iter().any(|one| one == KEY) {
        return;
    }
    tab.all.retain(|one| one != KEY);
    tab.docs.retain(|one| one != KEY);
    if let Some(tree) = tab.tree.clone().without(&KEY.to_string()) {
        tab.tree = tree;
    }
}

#[cfg(test)]
#[path = "settings_in_tests.rs"]
mod tests;
