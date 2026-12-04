//! The window's two bars besides the strip, as the deck tells them: the browser's toolbar (the
//! pages visited, the page's size, its comments, whose turn it is) and the status bar (the
//! project's Git as each read of it comes, and what runs for the app out of sight,
//! `status_items.rs`, on a refresh). What a refresh tells reaches a page only when it changed
//! (`Deck::say`).

use super::super::host::Shared;
use super::super::status_items;
use super::super::strip;
use super::super::{agents, sizes};
use super::{Deck, Part};

impl Deck {
    /// The browser's toolbar: the pages visited, the page's size, its comments and whose turn
    /// it is.
    pub(super) fn tell_nav(&self, shared: &Shared, nav: &wry::WebView) {
        let framed = (self.web.as_ref())
            .filter(|_| self.visible_browser().is_some())
            .and_then(|web| web.frame(None));
        let visited = strip::visited(&self.visited(shared));
        self.say((Part::Nav, nav), "visited", &visited);
        let (size, _, top) = self.content();
        let scale = sizes::place(size, top, framed).scale;
        self.say((Part::Nav, nav), "sizes", &sizes::script(framed, scale));
        let held = shared.comments.count();
        self.say(
            (Part::Nav, nav),
            "commenting",
            &strip::commenting(self.commenting, held),
        );
        self.say_turn(shared, nav);
    }

    /// Whose turn it is, and the agents installed (their marks where no tab is left), said to
    /// the navigation's view.
    fn say_turn(&self, shared: &Shared, nav: &wry::WebView) {
        let (acting, waiting) = shared.turn.now();
        let turn = strip::Turn::of(acting, self.commenting, waiting);
        let turn = turn.or_sent(shared.turn.last_sent());
        self.say((Part::Nav, nav), "turn", &strip::turn(turn));
        let starts = strip::starts(&agents::listed());
        self.say((Part::Nav, nav), "starts", &starts);
    }

    /// The status bar's own items, as their owners tell them now.
    pub(super) fn tell_status(&self) {
        if let Some(status) = &self.status {
            let script = status_items::script(&status_items::now());
            self.say((Part::Status, status), "items", &script);
        }
    }

    /// Let the sidebar update only the project for which the Git read was made.
    pub(in super::super) fn tell_git(&self, project: &str, status: &serde_json::Value) {
        let project = crate::page::json(&serde_json::json!(project));
        let status = crate::page::json(status);
        // The side draws its Git view; the status bar, the branch and the changes.
        for view in [&self.side, &self.status].into_iter().flatten() {
            let _ = view.evaluate_script(&format!("Git({project},{status})"));
        }
    }
}
