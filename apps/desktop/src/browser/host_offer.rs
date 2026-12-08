//! The offer bar's buttons (offer.rs): the one that does it, which the desk carries out (an
//! update) or the window (Localix Code for Chrome's page, opened in Chrome); the other puts the
//! offer off.

use super::On;

impl On<'_> {
    /// The bar's button that does it (`take`), or the other.
    pub(super) fn offer(&mut self, take: bool) {
        let Some(open) = self.deck.as_ref() else {
            return;
        };
        let bar = open.offered();
        let taken = self.shared.offers.clicked(bar.as_ref(), take);
        match taken.as_deref() {
            Some(crate::browser::offer::CHROME) => {
                if !crate::browser::platform::open_web(crate::browser::offer::CHROME_PAGE) {
                    log::warn!("window: the system did not open Localix Code for Chrome's page");
                }
            }
            Some(id) if id.starts_with(crate::browser::updates::OF_UPDATE) => {
                self.shared.heard("", crate::browser::Heard::Update);
            }
            _ => {}
        }
        open.refresh(self.shared);
    }
}
