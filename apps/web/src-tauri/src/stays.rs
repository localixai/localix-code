//! What the app's own WebView may show: the app's page, and nothing else, whatever asked for the
//! navigation (a link's menu of the system's, a press no script heard, a script). A web address
//! goes to the person's browser or to a page of the in-app browser, each a view of its own, never
//! over the app (`packages/ui/src/page/link-leave.tsx`). Pure.

use tauri::Url;

/// Whether the app's WebView may go to `url`; `dev` is the page's server in a build made to
/// develop it, none in any other.
pub(crate) fn stays_in_app(url: &Url, dev: Option<&Url>) -> bool {
    match url.scheme() {
        // A frame before its document, and a frame drawn from its own text (an HTML file's).
        "about" => matches!(url.path(), "blank" | "srcdoc"),
        // What the page itself made, named by the origin that made it.
        "blob" => Url::parse(url.path()).is_ok_and(|made_by| is_apps_own(&made_by, dev)),
        _ => is_apps_own(url, dev),
    }
}

/// Whether `url` is of the origin the app's page is served from: Tauri's own, by system, or `dev`.
fn is_apps_own(url: &Url, dev: Option<&Url>) -> bool {
    let place = |url: &Url| {
        (
            url.scheme().to_owned(),
            url.host_str().map(str::to_owned),
            url.port_or_known_default(),
        )
    };
    let served = matches!(
        (url.scheme(), url.host_str(), url.port()),
        // macOS and iOS; Android; Windows.
        ("tauri", Some("localhost"), None) | ("https" | "http", Some("tauri.localhost"), None)
    );
    served || dev.is_some_and(|dev| place(dev) == place(url))
}

#[cfg(test)]
#[path = "stays_tests.rs"]
mod tests;
