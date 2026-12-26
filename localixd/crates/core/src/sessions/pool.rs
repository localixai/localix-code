//! What the pool says of a harness reaches the sessions here: its process ended or never
//! started (its sessions fail their turns, its spare and learning end), the machine checked (the
//! session files followed, the next harness learned), a process ready (asked what it offers, the
//! openings that waited for it gone on with), a harness taken away (its learning ends).

use super::Sessions;
use crate::{World, harnesses};

impl Sessions {
    /// What the pool said of a harness: its sessions, spare and learning follow it.
    pub(super) fn on_pool(&mut self, world: &mut World, event: &harnesses::Event) {
        match event {
            harnesses::Event::Ended(harness) => {
                self.harness_ended(world, harness);
                self.spare_gone(harness);
                self.learn_gone(world, harness);
                self.harness_said(world, harness, false);
            }
            harnesses::Event::Checked => {
                self.follow(world.pool().entries());
                self.learn_next(world);
            }
            harnesses::Event::Looked => self.looked(world),
            harnesses::Event::Ready(harness) => {
                self.leftover.ready(world, harness);
                self.learn_ready(world, harness);
                self.harness_said(world, harness, true);
            }
            harnesses::Event::NotStarted(harness) | harnesses::Event::Unsupported(harness) => {
                self.spare_gone(harness);
                self.learn_gone(world, harness);
            }
            // Taken away: learning it ends, its process stopped when learning alone uses it.
            harnesses::Event::Removed(harness) => self.learn_gone(world, harness),
            harnesses::Event::SignIn(_) => {}
        }
    }
}
