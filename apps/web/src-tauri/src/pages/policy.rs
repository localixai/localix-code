//! What a page may load and where (TERM-136): a stranger's page loads only web addresses (`http`,
//! `https`) and the few the web itself makes (`about:`, `blob:`); anything else (a file, a custom
//! scheme that would start another app, `data:`, `javascript:`) is refused. A link or a script
//! that asks for a new window (`target=_blank`, `window.open`) does not get one: the ui is asked to
//! open the address as a page tab of its own, so a page never makes windows of the app. Pure: the
//! native view asks it at each navigation (`plugins/macos`, `pages`; Android's `PageView.kt`).

/// The schemes a page may load: the native view holds each navigation to them (Android's is told
/// them as its page opens).
pub(crate) const ALLOWED: [&str; 4] = ["http", "https", "about", "blob"];

/// An address's scheme, in lower case; none when it has none.
fn scheme(url: &str) -> Option<String> {
    let (scheme, _) = url.split_once(':')?;
    let plain = !scheme.is_empty()
        && scheme.starts_with(|c: char| c.is_ascii_alphabetic())
        && scheme
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.'));
    plain.then(|| scheme.to_ascii_lowercase())
}

/// Whether a page may load `url`.
pub(crate) fn allowed(url: &str) -> bool {
    scheme(url).is_some_and(|scheme| ALLOWED.contains(&scheme.as_str()))
}

/// Whether `url` can be a page of its own: a web address, which a new page tab opens.
pub(crate) fn openable(url: &str) -> bool {
    scheme(url).is_some_and(|scheme| scheme == "http" || scheme == "https")
}

/// What becomes of a navigation a page asks for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Navigation {
    /// It loads in the page.
    Here,
    /// The ui is asked to open it as a page tab of its own; nothing loads here.
    NewTab(String),
    /// It does not load.
    Refused,
}

/// Where the navigation to `url` goes: in a new window (`target=_blank`, `window.open`), or in
/// the page or one of its frames.
pub(crate) fn navigation(url: &str, new_window: bool) -> Navigation {
    if new_window {
        return if openable(url) {
            Navigation::NewTab(url.to_owned())
        } else {
            Navigation::Refused
        };
    }
    if allowed(url) {
        Navigation::Here
    } else {
        Navigation::Refused
    }
}

#[cfg(test)]
#[path = "policy_tests.rs"]
mod tests;
