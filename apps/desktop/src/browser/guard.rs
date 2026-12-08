//! Addresses and files as the app takes them: an address spelled so the system reads it, and a
//! picture written as text.

/// `url` as an address the system's URL type takes, spelled so (a space or a letter past ASCII
/// encoded); `None` for what is not an address at all, or a web address with no host.
pub fn loadable(url: &str) -> Option<String> {
    let parsed = url::Url::parse(url.trim()).ok()?;
    let web = matches!(parsed.scheme(), "http" | "https");
    if web && parsed.host_str().is_none_or(str::is_empty) {
        return None;
    }
    // What the person or the model wrote stays as written when it needs no spelling out.
    let plain = url.chars().all(|c| c.is_ascii_graphic());
    Some(match plain {
        true => url.to_string(),
        false => parsed.to_string(),
    })
}

fn of_kind(path: &std::path::Path, kinds: &[&str]) -> bool {
    (path.extension().and_then(|kind| kind.to_str()))
        .is_some_and(|kind| kinds.contains(&kind.to_ascii_lowercase().as_str()))
}

/// Whether the file at `path` is a picture written as text: it is looked at far more than it
/// is written, so a pick shows it drawn, and its text is the second way.
pub fn drawn(path: &std::path::Path) -> bool {
    of_kind(path, &["svg"])
}
