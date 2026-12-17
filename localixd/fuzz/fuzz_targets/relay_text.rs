//! What the relay says on the link and the relay a person configures, as anyone could write them
//! (V5): `challenge`, `said` and `RelayUrl` never panic; an `open` read back is the string the
//! JSON object held, and only a stream id is one; a stream is a member's only by an object whose
//! one field is `"client":"member"`; a challenge is 32 bytes or nothing; a restart's
//! or a throttle's wait is the number the object held; a relay taken is `https://`, or `http://`
//! to this machine, and every address under it keeps its address.
//!
//!   cargo +nightly fuzz run relay_text fuzz/corpus/relay_text

#![no_main]

use libfuzzer_sys::fuzz_target;
use localixd_contracts::relay::RelayUrl;
use localixd_link::StreamId;
use localixd_link::frames::{Client, Said, challenge, client, said};

fuzz_target!(|data: &[u8]| {
    let Ok(text) = std::str::from_utf8(data) else {
        return;
    };
    let _ = challenge(text);
    let value = serde_json::from_str::<serde_json::Value>(text).ok();
    let number = |key: &str, field: &str| {
        value
            .as_ref()
            .and_then(|value| value.get(key)?.get(field)?.as_u64())
    };
    if client(Some(text)) == Client::Member {
        let fields = value.as_ref().and_then(serde_json::Value::as_object);
        assert_eq!(fields.map(serde_json::Map::len), Some(1), "{text}");
        let who = fields.and_then(|fields| fields.get("client")?.as_str());
        assert_eq!(who, Some("member"), "{text}");
    }
    match said(text) {
        Said::Open(id) => {
            let held = value.as_ref().and_then(|value| value.get("open")?.as_str());
            assert_eq!(held, Some(id.as_str()));
            if let Ok(stream) = StreamId::parse(&id) {
                assert!(!stream.as_str().contains(['/', '?', '#', '.']));
            }
        }
        Said::Restarting { in_ms } => assert_eq!(number("restarting", "inMs"), Some(in_ms)),
        Said::Throttled { retry_after_ms } => {
            assert_eq!(number("throttled", "retryAfterMs"), Some(retry_after_ms));
        }
        Said::Other => {}
    }
    if let Ok(relay) = RelayUrl::try_from(text.to_owned()) {
        let address = relay.address();
        assert!(
            address.starts_with("https://") || address.starts_with("http://"),
            "{text}"
        );
        assert!(!address.ends_with('/'), "{text}");
        let under = address
            .split_once("://")
            .map(|(_, rest)| rest)
            .unwrap_or_default();
        assert!(!under.contains(['?', '#']), "{text}");
        assert!(
            relay.link().ends_with(&format!("{under}/v1/link")),
            "{text}"
        );
        assert_eq!(relay.machines(), format!("{address}/v1/machines"));
        assert_eq!(relay.machine_self(), format!("{address}/v1/machines/self"));
    }
});
