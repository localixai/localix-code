//! A place of the side brought to the person, the side opened first when it is shut (or slid
//! out from its rail) and its tree put away: its search, which takes the keyboard (Find Tab), and
//! its Git view (a chat's Changes or commit chip followed).

use super::super::host::Shared;
use super::super::strip::RAIL;
use super::Deck;

impl Deck {
    /// The side open and wide, out of the Files view, told so; whether there is a side.
    fn side_to_person(&mut self, shared: &Shared) -> bool {
        if self.side.is_none() {
            return false;
        }
        if !self.side_open {
            self.slide_side(shared);
        } else if self.side_wide() == RAIL {
            self.reveal_side();
        }
        crate::lock(&shared.kept).files = Some(false);
        self.tell_tree(shared, None);
        true
    }

    /// The side's search takes the keyboard.
    pub(crate) fn find_tab(&mut self, shared: &Shared) {
        if !self.side_to_person(shared) {
            return;
        }
        if let Some(side) = &self.side {
            let _ = side.focus();
            let _ = side.evaluate_script("K(\"find\")");
        }
    }

    /// The side's Git view in front: the view is the side page's own to switch (`SV` in
    /// `tree.js`), as the person's click on its tab does; the keys stay where they are.
    pub(crate) fn show_git(&mut self, shared: &Shared) {
        if !self.side_to_person(shared) {
            return;
        }
        if let Some(side) = &self.side {
            let _ = side.evaluate_script("window.SV && SV(\"git\")");
        }
    }
}
