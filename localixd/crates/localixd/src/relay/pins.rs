//! `machines.json` in the daemon's folder: the account's machines this daemon paired, each with
//! the Noise key its pairing proved (`docs/devices.md`, "Another machine of yours"). A later
//! connection to one is `IK` to that key alone, so a relay that swaps the machine cannot read or
//! speak for it. Written whole and private (S4); one that does not read is said, never guessed.

use std::collections::BTreeMap;
use std::path::Path;

use localixd_contracts::wire::base64::{decode_url, encode_url};
use serde::{Deserialize, Serialize};

/// The file, in the daemon's folder.
pub(crate) const PINS_FILE: &str = "machines.json";

/// The most machines kept: the relay links at most 16 to an account, so more is a damaged file.
const MOST: usize = 64;

/// One paired machine.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Pin {
    /// Its device id.
    device: String,
    /// Its Noise static key, base64url.
    key: String,
    /// Its name when it was paired, for a person reading the file.
    name: String,
}

/// The file's whole text.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct File {
    machines: Vec<Pin>,
}

/// The pinned keys by device id; none when there is no file.
///
/// # Errors
/// In words naming the file: one that cannot be read or is not such a list.
pub(crate) fn read(home: &Path) -> Result<BTreeMap<String, [u8; 32]>, String> {
    let path = home.join(PINS_FILE);
    let text = match std::fs::read(&path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(BTreeMap::new()),
        Err(error) => return Err(format!("{}: {error}", path.display())),
    };
    let file: File =
        serde_json::from_slice(&text).map_err(|error| format!("{}: {error}", path.display()))?;
    if file.machines.len() > MOST {
        return Err(format!("{}: more than {MOST} machines", path.display()));
    }
    file.machines
        .iter()
        .map(|pin| {
            let key = decode_url(&pin.key)
                .ok()
                .and_then(|key| key.try_into().ok());
            key.map(|key| (pin.device.clone(), key))
                .ok_or_else(|| format!("{}: {} has no key", path.display(), pin.device))
        })
        .collect()
}

/// Pins `key` for `device` (called `name`), in place of any key it had.
///
/// # Errors
/// In words: the file as it is cannot be read, or the new one cannot be written.
pub(crate) fn pin(home: &Path, device: &str, key: &[u8; 32], name: &str) -> Result<(), String> {
    let path = home.join(PINS_FILE);
    let mut file = match std::fs::read(&path) {
        Ok(text) => {
            serde_json::from_slice(&text).map_err(|error| format!("{}: {error}", path.display()))?
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => File::default(),
        Err(error) => return Err(format!("{}: {error}", path.display())),
    };
    file.machines.retain(|pin| pin.device != device);
    if file.machines.len() >= MOST {
        return Err(format!(
            "{}: {MOST} machines are paired already",
            path.display()
        ));
    }
    file.machines.push(Pin {
        device: device.to_owned(),
        key: encode_url(key),
        name: name.to_owned(),
    });
    let text = serde_json::to_vec_pretty(&file).map_err(|error| error.to_string())?;
    localixd_fs::builds::replace_private(&path, &text).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use localixd_os::{Native, PrivateFiles as _};

    use super::*;

    #[test]
    fn a_pin_replaces_the_machines_earlier_key_and_reads_back_private() {
        let home = tempfile::tempdir().unwrap();
        assert!(read(home.path()).unwrap().is_empty());
        let device = "0123456789abcdef0123456789abcdef";
        pin(home.path(), device, &[1; 32], "Studio").unwrap();
        pin(home.path(), device, &[2; 32], "Studio").unwrap();
        let pins = read(home.path()).unwrap();
        assert_eq!(pins.get(device), Some(&[2; 32]));
        assert_eq!(pins.len(), 1);
        let file = home.path().join(PINS_FILE);
        assert!(Native::is_private(&file), "{}", Native::describe(&file));
    }

    #[test]
    fn a_file_that_is_not_a_list_of_pins_is_said() {
        let home = tempfile::tempdir().unwrap();
        std::fs::write(
            home.path().join(PINS_FILE),
            "{\"machines\":[{\"device\":\"a\"}]}",
        )
        .unwrap();
        assert!(read(home.path()).unwrap_err().contains(PINS_FILE));
    }
}
