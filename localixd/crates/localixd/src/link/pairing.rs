//! What the machine tells the relay of the invites it holds, so a device outside the account
//! that has only a pairing code reaches it (`docs/link.md`, "Pairing from anywhere"): each invite's
//! nameplate is said on the link when it is held, again whenever the link comes up, and withdrawn
//! once a pairing takes it. The relay routes a stream asked for that nameplate to this machine,
//! as any other stream (`{"open": …}`); the pre-shared key never leaves the machine, and the
//! handshake (`XXpsk3`) is still the whole admission. Nothing here waits: the relay forgets a
//! nameplate at the moment it was told (E5).

use serde_json::json;

use super::keeper::Keeper;
use crate::clock;

/// `{"pairing": {"nameplate", "expiresInMs"}}`: route streams asked for `nameplate` here for
/// `expires_in` milliseconds.
pub(crate) fn announce(nameplate: &str, expires_in: u64) -> String {
    json!({ "pairing": { "nameplate": nameplate, "expiresInMs": expires_in } }).to_string()
}

/// `{"paired": "<nameplate>"}`: the invite is taken (whatever came of it); route no more.
pub(crate) fn withdraw(nameplate: &str) -> String {
    json!({ "paired": nameplate }).to_string()
}

impl Keeper {
    /// Says every invite still held on the link that just came up: a relay that restarted, or
    /// a link dialled after the invite, learns them again.
    pub(super) fn announce_held(&mut self) {
        let now = clock::unix_millis();
        for (nameplate, left) in self.invites.held(now) {
            self.say(announce(&nameplate, left));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_frames_are_the_documented_ones() {
        let nameplate = "0121137c3eb14b8d52a51d92c8b59e12";
        // Read back as JSON: the order of keys is serde_json's, which a feature may change.
        let read = |text: String| serde_json::from_str::<serde_json::Value>(&text).ok();
        assert_eq!(
            read(announce(nameplate, 600_000)),
            Some(json!({ "pairing": { "expiresInMs": 600_000, "nameplate": nameplate } }))
        );
        assert_eq!(
            read(withdraw(nameplate)),
            Some(json!({ "paired": nameplate }))
        );
    }
}
