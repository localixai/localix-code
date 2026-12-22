//! What a browser's stream through the relay tells the daemon of the browser: the name it gives
//! itself in a pairing, and the id its key makes. The clear bytes and the closes of a stream are
//! the crate `e2e`'s (`e2e::wire`).

use serde::{Deserialize, Serialize};

use crate::wire::chars_within;

/// The payload of a pairing's third message: what the browser calls itself, as UTF-8 JSON.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct PairingHello {
    /// The name, trimmed, 1 to 60 characters.
    #[serde(deserialize_with = "hello_name")]
    pub name: String,
}

fn hello_name<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    let name = String::deserialize(deserializer)?;
    let kept = name.trim();
    if chars_within(kept, 1, 60) {
        Ok(kept.to_owned())
    } else {
        Err(serde::de::Error::custom("a name of 1 to 60 characters"))
    }
}

/// The device id of a browser's key: `web-` and the first `length` hex characters of the
/// SHA-256 of its 32-byte public key (8, more when two keys share them).
#[must_use]
pub fn browser_device_id(key_hash_hex: &str, length: usize) -> String {
    let prefix: String = key_hash_hex.chars().take(length).collect();
    format!("web-{prefix}")
}

crate::wire::objects!(PairingHello,);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_hello_name_is_trimmed_and_bounded() {
        let hello: PairingHello = serde_json::from_str(r#"{"name":"  Phone "}"#).unwrap();
        assert_eq!(hello.name, "Phone");
        assert!(serde_json::from_str::<PairingHello>(r#"{"name":"   "}"#).is_err());
        assert_eq!(browser_device_id("0123456789abcdef", 8), "web-01234567");
    }
}
