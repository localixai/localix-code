//! How the app's own pages' WebViews are built (the strip's parts, a panel's page): each its own
//! document only, in the person's appearance.

use wry::{NewWindowResponse, WebView, WebViewBuilder};

/// `builder` for one of the app's own pages (the strip's parts, a panel): remembering
/// nothing, never taking the keyboard, drawing while the person works elsewhere, its own
/// document only (it goes nowhere else, opens no window, and downloads nothing).
pub(super) fn own_page(builder: WebViewBuilder) -> WebViewBuilder {
    use std::sync::atomic::{AtomicBool, Ordering};
    let first = AtomicBool::new(true);
    builder
        .with_incognito(true)
        .with_focused(false)
        .with_background_throttling(wry::BackgroundThrottlingPolicy::Disabled)
        .with_navigation_handler(move |_| first.swap(false, Ordering::SeqCst))
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_download_started_handler(|_, _| false)
}

/// One of the app's own pages (`own_page`), built in `window`: it takes the system's appearance
/// as the system's own web interfaces do, so its accent, selection and focus colours are the
/// person's (`platform::system_appearance`).
pub(super) fn build_own(
    builder: WebViewBuilder,
    window: &tao::window::Window,
) -> wry::Result<WebView> {
    let webview = build(builder, window)?;
    super::platform::system_appearance(&webview);
    Ok(webview)
}

#[cfg(not(target_os = "linux"))]
pub(super) fn build(builder: WebViewBuilder, window: &tao::window::Window) -> wry::Result<WebView> {
    builder.build_as_child(window)
}

#[cfg(target_os = "linux")]
pub(super) fn build(builder: WebViewBuilder, window: &tao::window::Window) -> wry::Result<WebView> {
    use tao::platform::unix::WindowExtUnix;
    use wry::WebViewBuilderExtUnix;
    let vbox = (window.default_vbox())
        .ok_or_else(|| std::io::Error::other("the window has no box to put a page in"))?;
    builder.build_gtk(vbox)
}
