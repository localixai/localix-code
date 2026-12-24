//! The extensions a browser lets start `localixd`: those of `data/extensions.json`, those the
//! person or an application's installer named (`localixd browsers --extension <ids>`), and those
//! the browser's file let in already, so no program's run takes another's extension away. An
//! extension is an id here and nothing more: which one connects changes nothing the daemon does.

use serde::Deserialize;

/// How a browser starts the host: the first argument is the extension's origin, as
/// `chrome-extension://<id>/`.
pub const ORIGIN_PREFIX: &str = "chrome-extension://";

/// The extensions let in without being named.
const BUILT_IN: &str = include_str!("../../data/extensions.json");

/// One of [`BUILT_IN`].
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Extension {
    id: String,
    /// What it is, for who reads the list.
    #[serde(rename = "name")]
    _name: String,
}

/// What is read of a browser's file.
#[derive(Deserialize)]
struct Written {
    allowed_origins: Vec<String>,
}

/// Whether `id` is an extension's: 32 letters from `a` to `p`, as Chromium makes them.
#[must_use]
pub(super) fn is_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|byte| matches!(byte, b'a'..=b'p'))
}

/// The ids the file `written` lets in; none when it cannot be read as one.
fn written_ids(written: &str) -> Vec<String> {
    let read = serde_json::from_str::<Written>(written).ok();
    read.into_iter()
        .flat_map(|file| file.allowed_origins)
        .filter_map(|origin| {
            let id = origin.strip_prefix(ORIGIN_PREFIX)?.strip_suffix('/')?;
            is_id(id).then(|| id.to_owned())
        })
        .collect()
}

/// The origins a browser's file lets in: the built-in ones, those `written` in it before and the
/// `named` ones, each once.
#[must_use]
pub(super) fn origins(written: Option<&str>, named: &[String]) -> Vec<String> {
    let built_in = serde_json::from_str::<Vec<Extension>>(BUILT_IN).unwrap_or_default();
    let mut ids: Vec<String> = Vec::new();
    let all = (built_in.into_iter().map(|each| each.id))
        .chain(written.into_iter().flat_map(written_ids))
        .chain(named.iter().cloned());
    for id in all {
        if !ids.contains(&id) {
            ids.push(id);
        }
    }
    ids.iter()
        .map(|id| format!("{ORIGIN_PREFIX}{id}/"))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The store's own and the one built from the repository: Chrome gives each its id.
    const OURS: [&str; 2] = [
        "chrome-extension://hpnkphckdijgfakclemldfecipodkole/",
        "chrome-extension://nnpccconldndckkkfgjhnininfjmapfp/",
    ];

    #[test]
    fn the_built_in_list_reads_and_holds_ids() {
        let list = serde_json::from_str::<Vec<Extension>>(BUILT_IN).unwrap();
        assert!(!list.is_empty() && list.iter().all(|each| is_id(&each.id)));
    }

    #[test]
    fn an_extension_named_once_stays_when_another_program_writes_the_file() {
        let other = "a".repeat(32);
        let origin = format!("{ORIGIN_PREFIX}{other}/");
        let first = origins(None, std::slice::from_ref(&other));
        assert_eq!(first, [OURS[0], OURS[1], &origin]);
        let written = serde_json::json!({ "allowed_origins": first }).to_string();
        assert_eq!(origins(Some(&written), &[]), first);
        assert_eq!(origins(Some(&written), &[other]), first);
    }

    #[test]
    fn what_is_no_extension_is_not_carried_over() {
        let written = r#"{ "allowed_origins": ["https://x.example/", "chrome-extension://*/"] }"#;
        assert_eq!(origins(Some(written), &[]), OURS);
        assert_eq!(origins(Some("not json"), &[]), OURS);
        assert!(!is_id("nnpccconldndckkkfgjhnininfjmapf") && !is_id(&"z".repeat(32)));
    }
}
