//! The devices' program, `twin`, downloaded by the daemon (`docs/protocol.md`, "`screens/install`"):
//! the release its pin names, from a server on this machine, held to its digest and put in the
//! daemon's folder, its bytes counted; a person's own is used when it is as new, and one too old is
//! said to be so. Nothing is downloaded by a list.

use std::collections::BTreeMap;
use std::os::unix::fs::PermissionsExt as _;
use std::path::Path;

use localixd::progress::Progress;
use localixd::twin::Twin;
use localixd_core::ScreensAnswer;
use serde_json::{Value, json};

use super::server::{Server, serve};
use super::tar::{Member, sha256, tar_gz};

const VERSION: &str = "0.4.0";

/// A `twin` of `version`, with one device.
fn script(version: &str) -> String {
    format!(
        "#!/bin/sh\ncase \"$1\" in\n version) echo '{{\"name\":\"localix-twin\",\"version\":\"{version}\"}}' ;;\n \
         list) echo '[{{\"name\":\"phone\",\"os\":\"ios\",\"state\":\"stopped\"}}]' ;;\nesac\n"
    )
}

/// A server of the release, the pin that names it with `digest`, and a daemon's `twin` whose PATH
/// holds the person's own `own`, where there is one.
async fn stand(home: &Path, digest: Option<&str>, own: Option<&str>) -> (Server, Twin) {
    let archive = tar_gz(&[Member::File(
        "twin".to_owned(),
        script(VERSION).leak(),
        0o755,
    )]);
    let size = archive.len();
    let real = sha256(&archive);
    let server = serve(BTreeMap::from([("/twin.tar.gz".to_owned(), archive)])).await;
    let pin = json!({
        "version": VERSION,
        "archive": format!("{}/twin.tar.gz", server.base),
        "sha256": digest.unwrap_or(&real),
        "size": size,
    });
    let file = home.join("pin.json");
    std::fs::write(&file, pin.to_string()).unwrap();
    let bin = home.join("bin");
    std::fs::create_dir_all(&bin).unwrap();
    if let Some(version) = own {
        let program = bin.join("twin");
        std::fs::write(&program, script(version)).unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    let env = BTreeMap::from([
        (
            "PATH".to_owned(),
            format!("{}:/usr/bin:/bin", bin.display()),
        ),
        ("LOCALIXD_TWIN_PIN".to_owned(), file.display().to_string()),
    ]);
    (server, Twin::new(env, home.join("daemon")))
}

fn said(answer: ScreensAnswer) -> Value {
    match answer {
        ScreensAnswer::Listed(devices) => serde_json::to_value(devices).unwrap(),
        ScreensAnswer::Created(id, _) => json!(id),
        ScreensAnswer::Opened(url) => json!(url),
        ScreensAnswer::Refused(why) | ScreensAnswer::Failed(why) => json!({ "why": why }),
    }
}

#[tokio::test]
async fn the_pinned_release_is_downloaded_once_and_used() {
    let home = tempfile::TempDir::new().unwrap();
    let (server, twin) = stand(home.path(), None, None).await;
    let missing = said(twin.list().await);
    assert_eq!(missing["twin"], "missing");
    assert_eq!(server.asked(), 0, "a list downloads nothing");

    let progress = Progress::none();
    let here = said(twin.install(&progress).await);
    assert_eq!(here["twin"], "here");
    assert_eq!(here["devices"][0]["id"], "phone");
    let whole = progress.downloaded().borrow().whole();
    let size = missing["size"].as_u64();
    assert_eq!(whole, size.map(|size| (size, Some(size))));
    assert!(home.path().join("daemon/twin/0.4.0/twin").is_file());

    assert_eq!(said(twin.install(&progress).await), here);
    assert_eq!(
        server.asked(),
        1,
        "one that is there is not downloaded again"
    );
}

#[tokio::test]
async fn a_download_that_is_not_the_pinned_one_leaves_nothing() {
    let home = tempfile::TempDir::new().unwrap();
    let other = "0".repeat(64);
    let (_server, twin) = stand(home.path(), Some(&other), None).await;
    let why = said(twin.install(&Progress::none()).await);
    assert!(why["why"].is_string(), "{why}");
    assert_eq!(said(twin.list().await)["twin"], "missing");
    let left = std::fs::read_dir(home.path().join("daemon/twin")).unwrap();
    assert_eq!(left.count(), 0);
}

#[tokio::test]
async fn a_persons_own_is_used_when_it_is_as_new() {
    let home = tempfile::TempDir::new().unwrap();
    let (server, twin) = stand(home.path(), None, Some("0.10.0")).await;
    let here = said(twin.install(&Progress::none()).await);
    assert_eq!(here["twin"], "here");
    assert_eq!(server.asked(), 0);
}

#[tokio::test]
async fn a_persons_own_too_old_is_said_and_the_daemons_takes_its_place() {
    let home = tempfile::TempDir::new().unwrap();
    let (_server, twin) = stand(home.path(), None, Some("0.3.9")).await;
    let old = said(twin.list().await);
    assert_eq!((&old["twin"], &old["devices"]), (&json!("old"), &json!([])));
    assert!(old["size"].is_u64());
    assert_eq!(said(twin.install(&Progress::none()).await)["twin"], "here");
}
