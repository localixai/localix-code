//! The MCP protocol revisions this server speaks, and which era a revision belongs to: modern
//! ones carry their version on every request, legacy ones agree on it once with `initialize`.

/// The modern revision: stateless, per-request metadata.
pub const MODERN: &str = "2026-07-28";

/// The legacy revisions, newest first: an `initialize` handshake, then bare requests.
pub const LEGACY: [&str; 4] = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

/// Every revision served, newest first: what `server/discover` and a version refusal list.
pub const SUPPORTED: [&str; 5] = [MODERN, LEGACY[0], LEGACY[1], LEGACY[2], LEGACY[3]];

/// Which family of revisions a request speaks.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Era {
    /// `2026-07-28` and later.
    Modern,
    /// `2025-11-25` and earlier.
    Legacy,
}

/// Whether `version` is a legacy revision this server speaks.
#[must_use]
pub fn is_legacy(version: &str) -> bool {
    LEGACY.contains(&version)
}

/// Whether `version` has the form of a revision (`YYYY-MM-DD`) dated at or after the modern one:
/// a request naming it means the modern era, supported or not.
#[must_use]
pub fn is_modern_form(version: &str) -> bool {
    let dated = version.len() == MODERN.len()
        && version.bytes().zip(MODERN.bytes()).all(|(have, want)| {
            (want == b'-') == (have == b'-') && (want == b'-' || have.is_ascii_digit())
        });
    dated && version >= MODERN
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_legacy_and_modern_revisions() {
        assert!(is_legacy("2025-11-25"));
        assert!(is_legacy("2024-11-05"));
        assert!(!is_legacy(MODERN));
        assert!(is_modern_form(MODERN));
        assert!(is_modern_form("2027-01-01"));
        assert!(!is_modern_form("2025-11-25"));
        assert!(!is_modern_form("not-a-date"));
    }
}
