//! The other apps of the computer: the text a person types there, a picture of its window, and a text put in its place.
//! [`Desk`] is all that is asked of a system, and [`desk`] the one place that knows which it is: a system has a strategy
//! of its own, or none, and then there is no such feature on it.
//!
//! What is read is somebody's text: it is kept only until [`Desk::forget`], and is in no log. Passwords and password
//! managers are left alone; of a terminal nothing is told unasked but what the person has selected in it.

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[cfg(any(target_os = "macos", test))]
mod ask;
#[cfg(target_os = "macos")]
#[allow(
    unsafe_code,
    reason = "the Swift part is reached by its C names, which Rust calls only with `unsafe`"
)]
mod mac;
mod parts;

pub use parts::{Part, part};

/// The other apps, by one system's own means. Every `told` is called once, on the thread that system has for its
/// windows and never within the call it was given with, so it is to hand its work on and return.
pub trait Desk: Send + Sync {
    /// What the system lets the app do. Asks the person nothing.
    fn allowed(&self) -> Allowed;

    /// Has the system ask the person for this, or shows them where it is allowed if it has asked before.
    fn allow(&self, what: Leave);

    /// Takes the text in front: what is selected, else all of the field the person types in, or its paragraph where that
    /// is long. The app in front keeps the keys, and must have them until this is told: one that tells nothing of its
    /// fields is asked to copy what is selected. An app that has to be woken first takes some seconds, once. One read at a
    /// time: a new one, or [`Desk::forget`], gives the last one up, which is told as [`Refused::None`].
    fn read(&self, told: Box<dyn FnOnce(Result<Taken, Refused>) + Send>);

    /// One question about the app in front, by its name; `args` and the answer are JSON.
    ///
    /// `look` tells the place the person is in, and never refuses for want of a text; with `quiet` they have not asked for
    /// it, nothing is copied for it, and it is refused once they are in another app. `go` opens the `app` of that name and
    /// tells the same of it: it comes in front, or, with `quiet`, stays behind what they have. The others are about the
    /// window these took, until [`Desk::forget`] or another look: `again` (the place anew, once they did something in that app; null, where
    /// they left it, or, but for `any`, there is no text and nothing chosen, and then the last look stands), `where` (the place in
    /// the app that is worked in now, by which nothing that was looked at changes), `icon` (the app's
    /// picture, as a data address), `around` (its words round the place; with `waits`, whether such words or a control so
    /// named are there, waited for at most `within` milliseconds), `outline` (its controls, each with a ref; with `at`, the
    /// one control at a place of the last picture), `act` (on one of them, or `at` a place where none stands), `keys`,
    /// `scroll`, `commands` (the app's menu, or the one that a `path` leads to) and `press-command`. With `place` `system`,
    /// `outline`, `act` and a wait are about what the system shows over every app: the menu bar's icons and what they have
    /// open. They are answered one after another, but for a wait, which holds up no other; each in some seconds at most,
    /// with what it has by then. A text that is looked at is one that
    /// [`Desk::put`] and [`Desk::shot`] are for, as one that is read.
    ///
    /// Three are about no window, and wait for none that is: `terms`, what an `app` of that name is told commands in, `tell`, one
    /// `command` to the app of that id, which the system may first ask the person about (with `asks`; else it is refused as `asks`), and
    /// `runs`, whether that app does.
    ///
    /// An `Err` is words an agent or a person can read; of `look`, but for a `quiet` one, one of `reads` (the system does not let the app),
    /// `closed` (a password manager) and `silent` (the app does not answer). `act` and `keys` need the app's own keys: the
    /// card gives them back first, and may stay in sight.
    fn ask(&self, what: &str, args: Value, told: Box<dyn FnOnce(Result<Value, String>) + Send>);

    /// Takes a picture of the window the last text was read in, or that was looked at: a JPEG no larger than a model looks
    /// at, the field outlined in magenta. None, where there is neither, or the system does not let the app see it, or the
    /// app is a terminal.
    fn shot(&self, told: Box<dyn FnOnce(Option<Vec<u8>>) + Send>);

    /// Puts `text` where the last one was read, as `how` says: only while that still stands there, in the same
    /// conversation, and over nothing the person has selected since; or, with [`How::Here`], where the caret is now in the
    /// app that is worked in. The clipboard is given back. What was read is forgotten by it: a text is put once.
    ///
    /// The card is to be hidden as this is called: while a window of the app's has the keys, nothing can be put into
    /// another's, and it is waited for only a second.
    fn put(&self, text: &str, how: How, told: Box<dyn FnOnce(Put) + Send>);

    /// The card is left: nothing of the text, nor of its window, is kept, and nothing more is read. A text on its way in
    /// is still put, and the clipboard given back.
    fn forget(&self);
}

/// The strategy of this system; none, where it has none. It starts nothing and asks nobody anything until it is called,
/// and has forgotten all it read once it is dropped. Each has what it read itself, and nothing of another's.
#[must_use]
pub fn desk() -> Option<Box<dyn Desk>> {
    #[cfg(target_os = "macos")]
    {
        mac::Mac::new().map(|mac| Box::new(mac) as Box<dyn Desk>)
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

/// What the system lets the app do.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Allowed {
    /// To read a text in other apps, and put one there.
    pub reads: bool,
    /// To see their windows. False too where the system is too old for it.
    pub sees: bool,
}

/// What the system is to ask the person for.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Leave {
    /// To read a text in other apps, and put one there.
    Reads,
    /// To see their windows.
    Sees,
    /// To hear the microphone: the page that records asks for it itself, and this shows where a no is taken back.
    Hears,
}

/// What was read.
#[derive(Clone, PartialEq, Serialize)]
pub struct Taken {
    /// The text; empty, nothing is typed there.
    pub text: String,
    /// Where it stands, or its field; none, where the app does not tell.
    pub frame: Option<Frame>,
    /// The app's name.
    pub app: String,
}

impl std::fmt::Debug for Taken {
    /// Without the text: it is a person's.
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let mut taken = f.debug_struct("Taken");
        taken.field("bytes", &self.text.len());
        taken.field("app", &self.app).finish_non_exhaustive()
    }
}

/// A place on the screen, in points, from the top left of the main one.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Frame {
    /// From the left.
    pub x: f64,
    /// From the top.
    pub y: f64,
    /// How wide it is.
    pub width: f64,
    /// How tall.
    pub height: f64,
}

/// Why no text was read.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Refused {
    /// A password's field.
    Secret,
    /// An app that is left alone: a password manager, or a terminal, whose text is not being written.
    Closed,
    /// It is too long to take: the person selects a part.
    Long,
    /// The app does not answer.
    Silent,
    /// No text is seen there.
    None,
}

/// How a text is put.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum How {
    /// In the place of what was read.
    Instead,
    /// Behind what was read, which stays as it is.
    After,
    /// Where the caret is now, in the place of what is selected there: nothing need have been read.
    Here,
}

/// What became of a text.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Put {
    /// It is where it was meant to be.
    Done,
    /// It is not put in, and on the clipboard for the person to paste.
    Copied {
        /// Why, in words for a person.
        why: &'static str,
    },
    /// The caret is in nothing that takes a text: it is on the clipboard, and the person is to show where it goes.
    Nowhere,
}

#[cfg(test)]
mod tests {
    use serde_json::{from_value, json, to_value};

    use super::{Allowed, How, Leave, Put, Refused, Taken, desk};

    #[test]
    fn the_page_reads_and_writes_these_as_its_contract_has_them() {
        let refused = [
            Refused::Secret,
            Refused::Closed,
            Refused::Long,
            Refused::Silent,
            Refused::None,
        ];
        let words = json!(["secret", "closed", "long", "silent", "none"]);
        assert_eq!(to_value(refused).ok(), Some(words));
        assert_eq!(to_value(Put::Done).ok(), Some(json!({"kind": "done"})));
        let copied = Put::Copied { why: "It moved" };
        let told = json!({"kind": "copied", "why": "It moved"});
        assert_eq!(to_value(copied).ok(), Some(told));
        let told = json!({"kind": "nowhere"});
        assert_eq!(to_value(Put::Nowhere).ok(), Some(told));
        let told = json!({"reads": false, "sees": false});
        assert_eq!(to_value(Allowed::default()).ok(), Some(told));
        assert_eq!(from_value(json!("after")).ok(), Some(How::After));
        assert_eq!(from_value(json!("here")).ok(), Some(How::Here));
        assert_eq!(from_value(json!("sees")).ok(), Some(Leave::Sees));
    }

    #[test]
    fn what_a_person_typed_is_in_no_log() {
        let taken = Taken {
            text: "my secret".to_owned(),
            frame: None,
            app: "Mail".to_owned(),
        };
        assert!(!format!("{taken:?}").contains("secret"));
    }

    #[test]
    fn a_system_has_its_strategy_or_none() {
        assert_eq!(desk().is_some(), cfg!(target_os = "macos"));
    }
}
