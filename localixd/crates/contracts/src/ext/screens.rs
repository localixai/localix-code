//! The devices with a screen on this machine (`_ai.localix/screens/*`): the virtual machines,
//! emulators and simulators a program of the machine, `twin`, runs. A client lists them, starts and
//! stops one, and sees and touches its screen: over the link by a `screen` channel
//! (`docs/channels.md`, "Screens"), on this machine at an address of its loopback that `open`
//! gives. The daemon passes the screen's bytes on unread. They need what a shell does
//! (`terminals.shell`): from a shell a device could run the program itself.
//!
//! These are not the person's own devices, which are paired with this machine
//! (`_ai.localix/devices/*`, [`super::devices`]).

use serde::{Deserialize, Serialize};

use crate::wire::{Count, Meta, Open, Variant, present, text};

fn screen_id(text: &str) -> Option<&str> {
    let mut bytes = text.bytes();
    let small = |byte: u8| byte.is_ascii_lowercase() || byte.is_ascii_digit();
    let fits = bytes.next().is_some_and(small) && bytes.all(|byte| small(byte) || byte == b'-');
    (fits && text.len() <= 63).then_some(text)
}

text!(
    /// A device by the name its program knows it by: `a-z`, `0-9` and `-`, never `-` first, at
    /// most 63, so it is always one argument and never an option.
    ScreenId,
    "a device's name (a-z, 0-9 and -, starting with a letter or a digit, at most 63)",
    screen_id
);

/// Whether a device runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScreenState {
    /// It runs: its screen can be opened.
    Running,
    /// It does not.
    Stopped,
    /// A client asked to start it, and it is not up yet.
    Starting,
}

impl Variant for ScreenState {}

/// Whether the program that runs the devices is on this machine.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TwinState {
    /// It is.
    Here,
    /// It is not: there is no device until a client asks for it (`install`).
    Missing,
    /// The person's own is older than this daemon needs: `install` brings one new enough.
    Old,
    /// It is being downloaded, as a client asked.
    Coming,
    /// It runs on no machine of this kind.
    Unavailable,
}

impl Variant for TwinState {}

/// One device.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct ScreenDevice {
    /// Its name, which a client asks for it by.
    pub id: ScreenId,
    /// What a person calls it.
    pub name: String,
    /// Its system as the program names it (`ios`, `android`, `macos`, `linux`).
    pub os: String,
    /// Whether it runs.
    pub state: Open<ScreenState>,
    /// What it was made from, where that is known.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// The devices, as `_ai.localix/screens/list` answers and `_ai.localix/screens/changed` tells them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct Screens {
    /// The devices, by name.
    pub devices: Vec<ScreenDevice>,
    /// Whether the program that runs them is here.
    pub twin: Open<TwinState>,
    /// How many bytes of it came, while it is on its way.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub received: Option<Count>,
    /// How many bytes it is, where there is one to download and its size is known.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<Count>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// The device `_ai.localix/screens/start`, `stop`, `remove` or `open` is about.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct ScreenParams {
    /// The device.
    pub id: ScreenId,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// A system a device can be made with here. A Mac is not one: its system takes half an hour to
/// prepare, which is a person's to begin in a terminal.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScreenOs {
    /// An iPhone: a simulator of this machine's Xcode.
    Ios,
    /// An Android phone: a copy of one made in Android Studio.
    Android,
    /// A Linux machine with a desktop.
    Linux,
}

/// The device `_ai.localix/screens/create` makes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct ScreensCreateParams {
    /// Its system.
    pub os: ScreenOs,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/screens/create`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct ScreensCreateResult {
    /// The new device, being started.
    pub id: ScreenId,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/screens/open`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct ScreensOpenResult {
    /// A WebSocket on this machine's loopback, taken once: its binary frames are the bytes of a
    /// `screen` channel, both ways.
    pub url: String,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

crate::wire::objects!(
    ScreenDevice,
    Screens,
    ScreenParams,
    ScreensCreateParams,
    ScreensCreateResult,
    ScreensOpenResult,
);

#[cfg(test)]
mod tests {
    use super::ScreenId;

    /// A device's name is an argument of the program: nothing that reads as an option, a path or
    /// two words is one.
    #[test]
    fn a_device_is_named_by_one_plain_word() {
        let (most, long) = ("a".repeat(63), "a".repeat(64));
        for bad in ["", "-f", "--force", "a b", "../x", "a/b", "A", "a_b", &long] {
            assert!(ScreenId::try_from(bad.to_owned()).is_err(), "{bad}");
        }
        for good in ["phone2", "ta-droid", "0", &most] {
            assert!(ScreenId::try_from(good.to_owned()).is_ok(), "{good}");
        }
    }
}
