//! What the person picked to comment on (TERM-136), as the pick posts it (`scripts/pick.js`): the
//! element's evidence (`ElementEvidence` of `packages/contracts/src/context.ts`) and the page it
//! was on. The page side cuts each part to its limit and leaves secrets out of the markup; it is
//! cut again here to the contract's limits (`ELEMENT_LIMITS`), since a page's script could have
//! changed what Localix's world sent, and a selector that would not fit is dropped rather than cut
//! into one that finds another element. Pure.

use serde::{Deserialize, Serialize};

/// The contract's limits, in characters (`ELEMENT_LIMITS`; held to it by a test).
pub(crate) struct Limits {
    pub(crate) text: usize,
    pub(crate) html: usize,
    pub(crate) name: usize,
    pub(crate) selector: usize,
}

pub(crate) const LIMITS: Limits = Limits {
    text: 300,
    html: 1000,
    name: 200,
    selector: 500,
};

/// The most a page's address and title keep.
const URL_MOST: usize = 2000;
const TITLE_MOST: usize = 300;

/// A box in the page's viewport, in CSS pixels.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub(crate) struct Box {
    pub(crate) x: f64,
    pub(crate) y: f64,
    pub(crate) width: f64,
    pub(crate) height: f64,
}

/// The viewport's size, in CSS pixels.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub(crate) struct Viewport {
    pub(crate) width: f64,
    pub(crate) height: f64,
}

/// An element as it was when picked (`ElementEvidence`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub(crate) struct Evidence {
    pub(crate) role: String,
    pub(crate) name: String,
    pub(crate) selector: Option<String>,
    pub(crate) text: String,
    pub(crate) html: String,
    #[serde(rename = "box")]
    pub(crate) bounds: Box,
    pub(crate) viewport: Viewport,
}

/// The element picked and the page it was on.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub(crate) struct Picked {
    pub(crate) element: Evidence,
    pub(crate) url: String,
    pub(crate) title: String,
}

/// What Localix's own scripts post to the native side.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum Posted {
    /// A pick ended: what was picked, or null when the person gave up.
    Picked { ask: u64, picked: Option<Picked> },
}

/// `text` cut to at most `most` characters.
fn clipped(text: &str, most: usize) -> String {
    text.chars().take(most).collect()
}

/// `picked` held to the limits.
fn held(picked: Picked) -> Picked {
    let element = picked.element;
    Picked {
        element: Evidence {
            role: clipped(&element.role, LIMITS.name),
            name: clipped(&element.name, LIMITS.name),
            selector: element
                .selector
                .filter(|selector| selector.chars().count() <= LIMITS.selector),
            text: clipped(&element.text, LIMITS.text),
            html: clipped(&element.html, LIMITS.html),
            bounds: element.bounds,
            viewport: element.viewport,
        },
        url: clipped(&picked.url, URL_MOST),
        title: clipped(&picked.title, TITLE_MOST),
    }
}

/// What a script posted, held to the limits; none when it is nothing of ours.
pub(crate) fn posted_of(body: &str) -> Option<Posted> {
    let Posted::Picked { ask, picked } = serde_json::from_str(body).ok()?;
    Some(Posted::Picked {
        ask,
        picked: picked.map(held),
    })
}

#[cfg(test)]
#[path = "evidence_tests.rs"]
mod tests;
