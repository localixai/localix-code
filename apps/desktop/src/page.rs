//! What the app's own pages share, whatever draws them (the board, the Store, an editor, a
//! terminal): the script each runs before its own (`page/kit.js`: what a page posts, how it
//! builds an element, the system's menu), and how words and data are put into a page so that
//! none of them is read as markup or as script. A page's module joins the kit to its script
//! with `concat!`, so the two are one script under one hash.

use serde_json::Value;

/// The find row's markup, one for every page that finds (the terminal's, the browser toolbar's,
/// the chat's): its look is `.finds` in frame.css, its words and keys `page/find.js`, which such
/// a page joins to its script.
pub const FIND_ROW: &str = include_str!("page/find.html");

/// `text` with what would be markup spelled out: a title, a name, a line of a page.
pub fn escaped(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// A trusted bundle mounts into one root. The caller supplies only build-time script and styles.
pub fn bundled(
    root: &'static str,
    title: &str,
    styles: &str,
    script: &str,
    sha384: &str,
) -> String {
    bundled_with(root, title, styles, script, sha384, "", "")
}

/// A bundle that may also draw pictures it holds as data (`img-src data:`), such as a tool's
/// screenshot in the chat; it still loads nothing from anywhere.
pub fn bundled_with_pictures(
    root: &'static str,
    title: &str,
    styles: &str,
    script: &str,
    sha384: &str,
) -> String {
    bundled_with(root, title, styles, script, sha384, "img-src data:; ", "")
}

/// A bundle with pictures (`bundled_with_pictures`) that finds in itself: the find row
/// (`FIND_ROW`) comes before its root, and its script joins `page/find.js`. Its icon font is
/// inside its styles as data, so it may draw a font from data and loads none from anywhere.
pub fn bundled_finding(
    root: &'static str,
    title: &str,
    styles: &str,
    script: &str,
    sha384: &str,
) -> String {
    bundled_with(
        root,
        title,
        styles,
        script,
        sha384,
        "img-src data:; font-src data:; ",
        FIND_ROW,
    )
}

fn bundled_with(
    root: &'static str,
    title: &str,
    styles: &str,
    script: &str,
    sha384: &str,
    more: &str,
    before: &str,
) -> String {
    let title = escaped(title);
    format!(
        "<!doctype html><html><head><meta charset=\"utf-8\">\
         <meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; {more}\
         style-src 'unsafe-inline'; script-src 'sha384-{sha384}'\">\
         <title>{title}</title><style>{styles}</style></head>\
         <body>{before}<div id=\"{root}\"></div><script>{script}</script></body></html>"
    )
}

/// `data` as a script holds it: JSON is script as it is, but for the two line ends a script
/// may not hold.
pub fn json(data: &Value) -> String {
    data.to_string()
        .replace('\u{2028}', "\\u2028")
        .replace('\u{2029}', "\\u2029")
}

/// The page's call that takes the person to its place `name` (`page/reveal.ts`): brought into
/// view and lit, now or as soon as the page draws it.
pub fn reveal(name: &str) -> String {
    format!("revealTarget({})", json(&Value::from(name)))
}

/// The SHA-384 of `script`, as a page's policy names the one script it runs.
#[cfg(test)]
pub fn digest(script: &str) -> String {
    use base64::Engine as _;
    use sha2::{Digest as _, Sha384};
    base64::engine::general_purpose::STANDARD.encode(Sha384::digest(script))
}

#[cfg(test)]
#[path = "page_tests.rs"]
mod tests;
