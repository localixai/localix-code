//! The link's one file in the daemon's folder, `link.status.json`, which `serve` writes and never
//! reads back (`localixd link --status` and the daemon's own status read it). Each write here is
//! blocking and small: the keeper runs them on the blocking pool, one at a time, so status writes
//! land in the order they were made.

use std::path::Path;

/// How the running daemon's link fares.
pub(crate) const LINK_STATUS: &str = "link.status.json";

/// Writes the status file whole (0600, renamed into place).
pub(super) fn write_status(path: &Path, text: &str) -> Result<(), String> {
    localixd_fs::builds::replace_private(path, text.as_bytes()).map_err(|error| error.to_string())
}

/// The host (and port) of an address, as `new URL(url).host` says it.
pub(crate) fn host_of(url: &str) -> &str {
    let rest = url.split_once("://").map_or(url, |(_, rest)| rest);
    rest.split(['/', '?', '#']).next().unwrap_or(rest)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_host_is_the_address_without_its_scheme_or_path() {
        assert_eq!(host_of("https://relay.example:8443"), "relay.example:8443");
        assert_eq!(host_of("wss://relay.example/v1/link"), "relay.example");
    }
}
