//! The app's updates and the localixd its chats use, as the center says them: an update being
//! fetched or installed is work that goes on, one that is ready waits for a restart, and one that
//! failed says why. Read from what the updater tells (update.rs), which keeps it; nothing is
//! kept here. No project's: they are the app's.

use super::sources::Source;
use super::{Do, Event, Kind, Leads};
use crate::desk::Desk;
use crate::update::{Stage, Told};

/// The app's updater and the localixd it keeps.
pub(super) struct Updates;

impl Source for Updates {
    fn gather(&self, _desk: &Desk) -> Vec<Event> {
        said(&crate::update::app().told())
    }
}

/// The center follows the app's updates, which the updater keeps outside the feed: whatever it
/// says changed, the center is gathered again. Only a window the person sees has one.
pub(in crate::desk) fn follow(desk: &std::sync::Arc<Desk>) {
    if desk.browser.is_none() {
        return;
    }
    let desk = std::sync::Arc::downgrade(desk);
    crate::update::app().on_change(move || {
        if let Some(desk) = desk.upgrade() {
            desk.paint_center();
        }
    });
}

/// The events of what the updater `told`.
pub(super) fn said(told: &Told) -> Vec<Event> {
    let mut events: Vec<Event> = app(told).into_iter().collect();
    events.extend(told.localixd.as_ref().map_or_else(Vec::new, localixd));
    events
}

/// The app's own update, at its stage. A check is short and says nothing.
fn app(told: &Told) -> Option<Event> {
    match &told.stage {
        Stage::Idle | Stage::Checking => None,
        Stage::Fetching { release, got, of } => {
            let version = release.version;
            let event = Event::new("working:update".into(), Kind::Working, "", "");
            Some(
                (event.says(
                    &format!("Updating Localix Code to {version}"),
                    fetched(*got, *of),
                ))
                .working(of.map(|of| share(*got, of))),
            )
        }
        Stage::Ready { release } => {
            let version = release.version;
            let id = format!("update:{version}");
            let notes = crate::browser::release_notes(&version.to_string());
            Some(
                (Event::new(id, Kind::Update, "", ""))
                    .says(
                        &format!("Localix Code {version} is ready"),
                        format!("You have {}. Restart to install it.", told.current),
                    )
                    .button("Restart", Do::Update)
                    .button("What’s New", Do::Open(Leads::Web(notes))),
            )
        }
        Stage::Failed { why } => Some(
            (Event::new(format!("unupdated:app:{why}"), Kind::Unupdated, "", ""))
                .says("Localix Code did not update", why.clone())
                .button("Try Again", Do::Check),
        ),
    }
}

/// The localixd the app keeps: one being installed, or why the last update of it failed.
fn localixd(told: &crate::update::DaemonTold) -> Vec<Event> {
    let installing = told.installing.map(|version| {
        (Event::new("working:localixd".into(), Kind::Working, "", ""))
            .says(&format!("Installing localixd {version}"), String::new())
            .working(None)
    });
    let failed = told.failed.as_ref().map(|why| {
        (Event::new(format!("unupdated:localixd:{why}"), Kind::Unupdated, "", ""))
            .says("localixd did not update", why.clone())
    });
    installing.into_iter().chain(failed).collect()
}

/// The share of `of` bytes `got` is, in hundredths: never past all of it.
fn share(got: u64, of: u64) -> u8 {
    if of == 0 {
        return 0;
    }
    u8::try_from((got.min(of) * 100) / of).unwrap_or(100)
}

/// How much of a download is here: `34 of 92 MB`, or `34 MB` where its size is not known.
fn fetched(got: u64, of: Option<u64>) -> String {
    const MB: u64 = 1_000_000;
    match of {
        Some(of) => format!("{} of {} MB", got / MB, of.div_ceil(MB)),
        None => format!("{} MB", got / MB),
    }
}

#[cfg(test)]
#[path = "updates_tests.rs"]
mod tests;
