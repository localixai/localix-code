//! What the screens family asks of the shell's keeper of the machine's devices with a screen
//! (`_ai.localix/screens/*`), and what it hears back. The keeper runs the program that runs them;
//! who may ask, and what is told of a start on its way, are the core's (`screens.rs`).

use localixd_contracts::ext::screens::{ScreenId, ScreenOs, Screens};

/// One call to the devices' keeper, answered by [`Input::Screens`](crate::Input::Screens).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ScreensAsk {
    /// The devices as they are now.
    List,
    /// Starts one; answered with the devices once its screen can be opened.
    Start(ScreenId),
    /// Stops one; answered with the devices once it is down.
    Stop(ScreenId),
    /// Deletes one with all that is in it; answered with the devices once it is gone.
    Remove(ScreenId),
    /// Downloads the program that runs them; answered with the devices once it is here.
    Install,
    /// Makes one of a system, under a name of the keeper's; answered `Created`.
    Create(ScreenOs),
    /// The live screen of one, at an address of this machine's loopback.
    Open(ScreenId),
}

/// The keeper's answer to a [`ScreensAsk`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ScreensAnswer {
    /// The devices, as they are after what was asked.
    Listed(Box<Screens>),
    /// The new device, and the devices with it among them.
    Created(ScreenId, Box<Screens>),
    /// Where the screen waits for its one connection.
    Opened(String),
    /// The program said no, or is not here: `-32600` with its words, which a person reads.
    Refused(String),
    /// The keeper could not ask it (none runs, a port not taken): `-32603` with these words.
    Failed(String),
}
