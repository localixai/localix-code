//! What the tests build their cases from.

use localixd_config::MergeError;
use localixd_config::harnesses::UserConfig;
use localixd_config::merge::{Sourced, Sources, merge_definitions, merge_sourced};
use localixd_harness::definition::HarnessDefinition;

/// A definition from the JSON a test writes it in.
pub(crate) fn def(value: serde_json::Value) -> HarnessDefinition {
    serde_json::from_value(value).unwrap()
}

/// `harnesses.toml`'s text, which must parse.
pub(crate) fn config(text: &str) -> UserConfig {
    UserConfig::parse(text).unwrap()
}

/// The three sources merged, as `merge_definitions` merges them.
pub(crate) fn merged(
    config: &UserConfig,
    installed: &[HarnessDefinition],
    detected: &[HarnessDefinition],
) -> Result<Vec<HarnessDefinition>, MergeError> {
    merge_definitions(Sources {
        config,
        installed,
        detected,
    })
}

/// As [`merged`], with each one's source.
pub(crate) fn sourced(
    config: &UserConfig,
    installed: &[HarnessDefinition],
    detected: &[HarnessDefinition],
) -> Result<Vec<Sourced>, MergeError> {
    merge_sourced(Sources {
        config,
        installed,
        detected,
    })
}

/// The ids, in order.
pub(crate) fn ids(definitions: &[HarnessDefinition]) -> Vec<String> {
    definitions.iter().map(|each| each.id.to_string()).collect()
}

/// A definition as JSON, for comparing with what a test expects.
pub(crate) fn json(definition: &HarnessDefinition) -> serde_json::Value {
    serde_json::to_value(definition).unwrap()
}

/// The base set a Unix daemon gives every harness (R6: the composition root's, from
/// `localixd-os`), as the recordings and these cases were made with: a pure crate is tested with
/// values, never with what the system it runs on would give.
pub(crate) const BASE: &[&str] = &[
    "PATH",
    "HOME",
    "USER",
    "LOGNAME",
    "SHELL",
    "LANG",
    "LC_*",
    "TMPDIR",
    "TERM",
    "BROWSER",
    "XDG_*",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "no_proxy",
    "SSL_CERT_FILE",
    "SSL_CERT_DIR",
    "NODE_EXTRA_CA_CERTS",
];
