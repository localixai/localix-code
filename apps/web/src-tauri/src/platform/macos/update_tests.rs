//! Tests of the Mac's updater as a person meets it: a signed manifest read from a server on this
//! machine's loopback (plain HTTP, as a dev build's Mac serves it), a newer app offered, fetched,
//! made ready and put in the app's place; a manifest signed by another key, an older one and a
//! build with no key taken by nothing.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::io::{BufRead as _, BufReader, Write as _};
use std::net::TcpListener;
use std::sync::OnceLock;

use localix_code_update::sshsig::NAMESPACE;
use localix_code_update::testing::{key, key_line, sign};

use super::*;
use crate::platform::macos::keeper::run::tests::folder;
use crate::platform::macos::update::stage::IDENTIFIER;
use crate::platform::macos::update::stage::tests::published;

/// Serves the files of `site` over plain HTTP on the loopback; answers its address.
fn serve(site: PathBuf) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let mut line = String::new();
            let mut reader = BufReader::new(&stream);
            reader.read_line(&mut line).unwrap_or_default();
            let path = line.split_whitespace().nth(1).unwrap_or("/").to_owned();
            let body = std::fs::read(site.join(path.trim_start_matches('/')));
            let mut stream = &stream;
            let _ = match body {
                Ok(body) => write!(
                    stream,
                    "HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                    body.len()
                )
                .and_then(|()| stream.write_all(&body)),
                Err(_) => write!(
                    stream,
                    "HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\n\r\n"
                ),
            };
        }
    });
    format!("http://127.0.0.1:{port}")
}

/// A manifest of `serial` offering `release` for Apple silicon, as a release writes it.
fn manifest_of(serial: u64, release: &AppRelease) -> String {
    let mut manifest: serde_json::Value =
        serde_json::from_str(localix_code_update::testing::SAMPLE).unwrap();
    manifest["serial"] = serial.into();
    manifest["apps"]["darwin-aarch64"] = serde_json::to_value(release).unwrap();
    serde_json::to_string_pretty(&manifest).unwrap()
}

/// `manifest` published in `site`, signed by the key of `seed`.
fn publish(site: &Path, manifest: &str, seed: u8) {
    std::fs::write(site.join("manifest.json"), manifest).unwrap();
    let sig = sign(&key(seed), manifest.as_bytes(), NAMESPACE);
    std::fs::write(site.join("manifest.json.sig"), sig).unwrap();
}

/// Where the app stands in these tests: one place for the process, as a fn pointer asks.
fn the_place() -> Result<PathBuf, String> {
    static PLACE: OnceLock<PathBuf> = OnceLock::new();
    Ok(PLACE
        .get_or_init(|| folder("update-place").join("Localix Code.app"))
        .clone())
}

fn anyone(_: &Path) -> Result<(), String> {
    Ok(())
}

fn updater(dir: &Path, url: &str, key_line: String) -> Updater {
    Updater::new(Given {
        current: "0.1.0".to_owned(),
        dir: dir.to_path_buf(),
        url: format!("{url}/manifest.json"),
        key: key_line,
        plain_http: true,
        platform: Some("darwin-aarch64".to_owned()),
        place: the_place,
        trusted: anyone,
    })
}

#[test]
fn a_newer_app_is_offered_made_ready_and_put_in_place() {
    let site = folder("update-site");
    let url = serve(site.clone());
    let mut release = published(&site, "app.zip", IDENTIFIER, "0.2.0");
    release.url = format!("{url}/app.zip");
    publish(&site, &manifest_of(10, &release), 3);
    let dir = folder("update-whole");
    let updater = updater(&dir, &url, key_line(&key(3)));
    updater.check().unwrap();
    let view = updater.view();
    assert!(matches!(view.app, AppState::Available { ref to, .. } if to == "0.2.0"));
    assert!(view.checked.is_some() && view.signed && view.auto.is_none());
    updater.fetch_app();
    assert_eq!(updater.view().app, AppState::Ready { to: "0.2.0".into() });
    // Started again with the update still ready on disk: ready at once.
    let again = self::updater(&dir, &url, key_line(&key(3)));
    assert_eq!(again.view().app, AppState::Ready { to: "0.2.0".into() });
    assert_eq!(again.view().checked, view.checked);
    let place = the_place().unwrap();
    std::fs::create_dir_all(&place).unwrap();
    let placed = updater.apply().unwrap();
    assert_eq!(placed.place, place);
    let version = stage::info(&place, "CFBundleShortVersionString").unwrap();
    assert_eq!(version, "0.2.0");
    assert!(
        placed.old.is_dir(),
        "the old app waits aside until the new one runs"
    );
    std::fs::remove_dir_all(place.parent().unwrap()).unwrap();
    std::fs::remove_dir_all(dir).unwrap();
    std::fs::remove_dir_all(site).unwrap();
}

#[test]
fn a_manifest_signed_by_another_key_is_refused_and_offers_nothing() {
    let site = folder("update-forged");
    let url = serve(site.clone());
    let release = published(&site, "app.zip", IDENTIFIER, "0.2.0");
    publish(&site, &manifest_of(10, &release), 4);
    let dir = folder("update-forged-dir");
    let updater = updater(&dir, &url, key_line(&key(3)));
    let refused = updater.check().unwrap_err();
    assert!(refused.contains("another key"), "{refused}");
    assert_eq!(updater.view().app, AppState::Current);
    assert!(!dir.join("manifest.json").exists(), "nothing of it is kept");
    std::fs::remove_dir_all(dir).unwrap();
    std::fs::remove_dir_all(site).unwrap();
}

#[test]
fn an_older_manifest_after_a_newer_one_is_refused() {
    let site = folder("update-replay");
    let url = serve(site.clone());
    let mut release = published(&site, "app.zip", IDENTIFIER, "0.2.0");
    release.url = format!("{url}/app.zip");
    publish(&site, &manifest_of(10, &release), 3);
    let dir = folder("update-replay-dir");
    let updater = updater(&dir, &url, key_line(&key(3)));
    updater.check().unwrap();
    publish(&site, &manifest_of(9, &release), 3);
    assert!(updater.check().unwrap_err().contains("older"));
    std::fs::remove_dir_all(dir).unwrap();
    std::fs::remove_dir_all(site).unwrap();
}

#[test]
fn a_build_without_a_key_looks_for_nothing() {
    let dir = folder("update-unsigned");
    let updater = Arc::new(updater(&dir, "http://127.0.0.1:9", String::new()));
    updater.look(true);
    let view = updater.view();
    assert!(!view.signed && !view.checking);
    assert_eq!(view.finish, Finish::Restart);
    std::fs::remove_dir_all(dir).unwrap();
}

/// An update found but not made ready before the app ended: the next start's look, though none is
/// due so soon, still makes it ready.
#[test]
fn a_look_not_due_still_makes_ready_an_update_that_waits() {
    let site = folder("update-waits");
    let url = serve(site.clone());
    let mut release = published(&site, "app.zip", IDENTIFIER, "0.2.0");
    release.url = format!("{url}/app.zip");
    publish(&site, &manifest_of(10, &release), 3);
    let dir = folder("update-waits-dir");
    updater(&dir, &url, key_line(&key(3))).check().unwrap();
    // Nothing newer is read: only what was kept.
    std::fs::remove_file(site.join("manifest.json")).unwrap();
    let again = Arc::new(updater(&dir, &url, key_line(&key(3))));
    let (tell, told) = std::sync::mpsc::channel();
    let watched = Arc::downgrade(&again);
    again.on_change(Arc::new(move || {
        let view = watched.upgrade().unwrap().view();
        if !matches!(view.app, AppState::Downloading { .. }) {
            tell.send((view.app, view.checking, view.error)).unwrap();
        }
    }));
    again.look(false);
    let ended = told.recv_timeout(Duration::from_secs(60)).unwrap();
    let ready = AppState::Ready { to: "0.2.0".into() };
    assert_eq!(ended, (ready, false, None));
    std::fs::remove_dir_all(dir).unwrap();
    std::fs::remove_dir_all(site).unwrap();
}
