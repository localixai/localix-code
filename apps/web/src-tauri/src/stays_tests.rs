//! What the app's own WebView may show, address by address.

#![allow(clippy::unwrap_used)]

use tauri::Url;

use super::stays_in_app;

const DEV: &str = "http://127.0.0.1:5314/";

fn stays(url: &str, dev: Option<&str>) -> bool {
    let dev = dev.map(|dev| Url::parse(dev).unwrap());
    stays_in_app(&Url::parse(url).unwrap(), dev.as_ref())
}

#[test]
fn the_apps_own_page_is_shown_on_every_system() {
    for url in [
        "tauri://localhost",
        "tauri://localhost/index.html?window=w2",
        "https://tauri.localhost/?machine=x#/c/1",
        "http://tauri.localhost/",
        "about:blank",
        "about:srcdoc",
        "blob:tauri://localhost/0b1c",
        "blob:https://tauri.localhost/0b1c",
    ] {
        assert!(stays(url, None), "{url}");
    }
}

#[test]
fn no_other_address_takes_the_apps_place() {
    let shown: Vec<&str> = [
        "https://evil.example/",
        "http://tauri.localhost.evil.example/",
        "https://tauri.localhost@evil.example/",
        "https://tauri.localhost:8443/",
        "tauri://evil.example/",
        "blob:https://evil.example/0b1c",
        "data:text/html,hello",
        "file:///etc/hosts",
        "about:config",
        DEV,
    ]
    .into_iter()
    .filter(|url| stays(url, None))
    .collect();
    assert!(shown.is_empty(), "shown: {shown:?}");
}

#[test]
fn a_build_made_to_develop_the_page_shows_its_server_too() {
    assert!(stays("http://127.0.0.1:5314/?window=w2", Some(DEV)));
    assert!(stays("blob:http://127.0.0.1:5314/0b1c", Some(DEV)));
    assert!(!stays("http://127.0.0.1:9000/", Some(DEV)));
    assert!(!stays("https://evil.example/", Some(DEV)));
}
