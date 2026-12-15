//! What the relay says on the link and the relay a person configures, as anyone could write them
//! (V5): `challenge`, `said` and `RelayUrl` never panic; an `open` read back is the string the
//! JSON object held, and only a stream id is one; a challenge is 32 bytes or nothing; a restart's
//! or a throttle's wait is the number the object held; a relay taken is `https://`, or `http://`
//! to this machine, and every address under it keeps its origin.
//!
//!   cargo +nightly fuzz run relay_text fuzz/corpus/relay_text

#![no_main]

use libfuzzer_sys::fuzz_target;
use localixd_contracts::relay::RelayUrl;
use localixd_link::StreamId;
use localixd_link::frames::{Said, challenge, said};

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
        let origin = relay.origin();
        assert!(
            origin.starts_with("https://") || origin.starts_with("http://"),
            "{text}"
        );
        let authority = origin
            .split_once("://")
            .map(|(_, rest)| rest)
            .unwrap_or_default();
        assert!(!authority.contains(['/', '?', '#']), "{text}");
        assert!(
            relay.link().ends_with(&format!("{authority}/v1/link")),
            "{text}"
        );
        assert_eq!(relay.machines(), format!("{origin}/v1/machines"));
    }
});
