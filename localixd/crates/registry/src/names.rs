//! Package names as npm and the Python package index write them: which specs are plain names, which
//! bin of a package runs, and how a name is compared. Hand-written over regular expressions
//! read exactly, so a text is taken or refused as those expressions say.

use serde_json::Value;

/// `[a-z0-9~][a-z0-9._~-]*`: one part of an npm name.
fn npm_part(part: &str) -> bool {
    part.as_bytes().split_first().is_some_and(|(first, rest)| {
        (first.is_ascii_lowercase() || first.is_ascii_digit() || *first == b'~')
            && rest.iter().all(|byte| {
                byte.is_ascii_lowercase()
                    || byte.is_ascii_digit()
                    || matches!(byte, b'.' | b'_' | b'~' | b'-')
            })
    })
}

/// An npm name: an optional `@scope/`, never a leading dash (it would be an option to npx), no
/// path (`^(?:@[a-z0-9~][a-z0-9._~-]*\/)?[a-z0-9~][a-z0-9._~-]*$`).
#[must_use]
pub fn is_npm_name(name: &str) -> bool {
    match name.strip_prefix('@') {
        Some(scoped) => scoped
            .split_once('/')
            .is_some_and(|(scope, name)| npm_part(scope) && npm_part(name)),
        None => npm_part(name),
    }
}

/// Why a package spec is not taken.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum SpecError {
    /// A range, a tag, an option, a path or an address.
    #[error("npx package {} is not a plain package name", quoted(.spec))]
    NotPlain {
        /// The spec.
        spec: String,
    },
    /// A version that is not one version.
    #[error("npx package {} is not pinned to one version", quoted(.spec))]
    NotPinned {
        /// The spec.
        spec: String,
    },
}

/// `text` as `JSON.stringify` writes it.
#[must_use]
pub fn quoted(text: &str) -> String {
    serde_json::to_string(text).unwrap_or_default()
}

/// The script `npx <name>` runs, as npm picks it from a manifest's `bin`: the text itself, the
/// only entry, or the entry named as the package without its scope.
pub(crate) fn npm_bin<'b>(bin: &'b Value, name: &str) -> Option<&'b str> {
    match bin {
        Value::String(path) => Some(path),
        Value::Object(bins) if bins.len() == 1 => bins.values().next()?.as_str(),
        Value::Object(bins) => bins.get(name.rsplit('/').next()?)?.as_str(),
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::Array(_) => None,
    }
}

/// The npm package name of a registry spec, its version dropped; none when it is not a name.
#[must_use]
pub fn npm_name(spec: &str) -> Option<&str> {
    let name = match spec.rfind('@') {
        Some(at) if at > 0 => spec.get(..at)?,
        _ => spec,
    };
    is_npm_name(name).then_some(name)
}

/// The Python package name of a registry spec, its version and extras dropped: what comes before
/// the first `==`, `@` or `[`.
#[must_use]
pub fn pypi_name(spec: &str) -> &str {
    let cut = [spec.find("=="), spec.find('@'), spec.find('[')]
        .into_iter()
        .flatten()
        .min();
    cut.and_then(|cut| spec.get(..cut)).unwrap_or(spec)
}

/// A Python package name compared as the index does: lowercase, any run of `-`, `_` and `.` one dash.
#[must_use]
pub fn pypi_normal(name: &str) -> String {
    let mut out = String::with_capacity(name.len());
    let mut in_run = false;
    for c in name.chars() {
        if matches!(c, '-' | '_' | '.') {
            if !in_run {
                out.push('-');
            }
            in_run = true;
        } else {
            out.extend(c.to_lowercase());
            in_run = false;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_and_their_normal_forms() {
        assert_eq!(npm_name("@example/agent@1.2.3"), Some("@example/agent"));
        assert_eq!(npm_name("@example/agent"), Some("@example/agent"));
        assert_eq!(npm_name("Agent"), None);
        assert_eq!(pypi_name("example-agent==1.2.3"), "example-agent");
        assert_eq!(pypi_name("agent[acp]@1.0.0"), "agent");
        assert_eq!(pypi_normal("Example__Agent.x"), "example-agent-x");
    }
}
