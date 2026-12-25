//! The devices' keeper against a script that plays their program: its commands' answers, a device
//! put away as it can be, and a screen seen through its one-use port, whose client hears why when
//! there is nothing to see.

use std::collections::BTreeMap;
use std::os::unix::fs::PermissionsExt as _;
use std::path::Path;

use localixd_contracts::ext::screens::{ScreenId, ScreenOs};
use localixd_core::ScreensAnswer;
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::TcpStream;

use super::{Door, Twin};

/// Plays the program, newer than any release this daemon asks for: `list` says `list.json` beside it, `up` and `down` are written down, a view
/// says `on` and then whatever it is told, `create` puts what it made into the list, and there is
/// no Android here and no device `nobody`.
const PLAYS: &str = r#"#!/bin/sh
here=$(dirname "$0")
case "$1 $2" in
  "version "*) echo '{"version":"999.0.0"}' ;;
  "list "*) cat "$here/list.json" ;;
  *" nobody") [ "$3" = --json ] && echo '{"error":{"code":"not_found","message":"no twin named nobody"}}'
     echo "twin: not_found: no twin named nobody" >&2; exit 3 ;;
  "create android") echo '{"error":{"code":"not_found","message":"no Android SDK: install Android Studio"}}'; exit 3 ;;
  "create "*) echo "$@" >> "$here/asked"; echo '{"created":"it"}'
     echo "[{\"name\":\"$2\",\"os\":\"$4\",\"state\":\"stopped\"}]" > "$here/list.json" ;;
  "up "*|"down "*|"rm "*) echo "$@" >> "$here/asked"; echo '{}' ;;
  "view "*) printf on; cat ;;
esac
"#;

/// The program in `home`, with `rows` for its list.
fn plays(home: &Path, rows: &Value) -> Twin {
    let file = home.join("twin");
    std::fs::write(&file, PLAYS).unwrap();
    std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o700)).unwrap();
    std::fs::write(home.join("list.json"), rows.to_string()).unwrap();
    let path = format!("{}:/usr/bin:/bin", home.display());
    Twin::new(
        BTreeMap::from([("PATH".to_owned(), path)]),
        home.to_path_buf(),
    )
}

fn id(name: &str) -> ScreenId {
    ScreenId::try_from(name.to_owned()).unwrap()
}

fn said(answer: ScreensAnswer) -> Value {
    match answer {
        ScreensAnswer::Listed(devices) => serde_json::to_value(devices).unwrap(),
        ScreensAnswer::Created(id, devices) => json!({ "made": id, "of": devices.devices }),
        ScreensAnswer::Opened(url) => json!(url),
        ScreensAnswer::Refused(why) | ScreensAnswer::Failed(why) => json!({ "why": why }),
    }
}

/// "missing is a state with how to get it, not an error"; found where its installer puts it.
#[tokio::test]
async fn the_program_is_found_where_it_is_installed_or_is_missing() {
    let home = tempfile::TempDir::new().unwrap();
    let env = BTreeMap::from([
        ("HOME".to_owned(), home.path().display().to_string()),
        ("PATH".to_owned(), "/usr/bin:/bin".to_owned()),
    ]);
    let twin = Twin::new(env, home.path().join("daemon"));
    let none = if super::runs_here() {
        "missing"
    } else {
        "unavailable"
    };
    let missing = said(twin.list().await);
    assert_eq!(missing["twin"], none);
    assert_eq!(missing["devices"], json!([]));
    let bin = home.path().join(".local/bin");
    std::fs::create_dir_all(&bin).unwrap();
    plays(&bin, &json!([]));
    assert_eq!(
        said(twin.list().await),
        json!({ "devices": [], "twin": "here" })
    );
}

/// "suspended where the engine can"; a command that fails says its own words.
#[tokio::test]
async fn a_device_is_started_put_away_and_deleted() {
    let home = tempfile::TempDir::new().unwrap();
    let rows = json!([
        { "name": "phone", "os": "ios", "state": "running" },
        { "name": "mac", "os": "macos", "state": "running", "machine": { "suspendable": true } },
    ]);
    let twin = plays(home.path(), &rows);
    for answer in [
        twin.start(&id("phone")).await,
        twin.stop(&id("phone")).await,
        twin.stop(&id("mac")).await,
        twin.remove(&id("phone")).await,
    ] {
        assert_eq!(said(answer)["devices"][0]["id"], "phone");
    }
    let asked = std::fs::read_to_string(home.path().join("asked")).unwrap();
    assert_eq!(
        asked,
        "up phone --json\ndown phone --json\ndown mac --suspend --json\nrm phone --json\n"
    );
    let why = json!({ "why": "no twin named nobody" });
    assert_eq!(said(twin.start(&id("nobody")).await), why);
}

/// "the name made by localixd": the first of its kind nobody has; what the machine lacks is said in
/// the program's own words.
#[tokio::test]
async fn a_device_is_made_under_a_free_name() {
    let home = tempfile::TempDir::new().unwrap();
    let row = |name: &str| json!({ "name": name, "os": "ios", "state": "stopped" });
    // One whose record does not read holds its name all the same.
    let broken = json!({ "name": "iphone-2", "state": "unknown", "error": "no record" });
    let twin = plays(
        home.path(),
        &json!([row("iphone"), broken, row("iphone-4")]),
    );
    let made = said(twin.create(ScreenOs::Ios).await);
    assert_eq!(made["made"], "iphone-3");
    assert_eq!(made["of"][0]["id"], "iphone-3", "among the devices");
    let made = said(twin.create(ScreenOs::Linux).await);
    assert_eq!(made["made"], "linux");
    let asked = std::fs::read_to_string(home.path().join("asked")).unwrap();
    assert_eq!(
        asked,
        "create iphone-3 --os ios --json\ncreate linux --os linux --json\n"
    );
    let why = json!({ "why": "no Android SDK: install Android Studio" });
    assert_eq!(said(twin.create(ScreenOs::Android).await), why);
}

/// The client's end of a view: a WebSocket spoken by hand.
struct Client(TcpStream);

impl Client {
    /// Asks for `path` at the port of `url`: the client, or the status it was refused with.
    async fn open(url: &str, path: Option<&str>) -> Result<Self, String> {
        let rest = url.strip_prefix("ws://").unwrap();
        let (host, name) = rest.split_once('/').unwrap();
        let path = path.unwrap_or(name);
        let mut stream = TcpStream::connect(host).await.unwrap();
        let head = format!(
            "GET /{path} HTTP/1.1\r\nhost: {host}\r\nupgrade: websocket\r\nconnection: Upgrade\r\n\
             sec-websocket-version: 13\r\nsec-websocket-key: dGhlIHNhbXBsZSBub25jZQ==\r\n\
             sec-websocket-protocol: localix-screen.v1\r\n\r\n"
        );
        stream.write_all(head.as_bytes()).await.unwrap();
        let mut answer = Vec::new();
        while !answer.ends_with(b"\r\n\r\n") {
            answer.push(stream.read_u8().await.unwrap());
        }
        let answer = String::from_utf8(answer).unwrap();
        if answer.starts_with("HTTP/1.1 101") {
            Ok(Self(stream))
        } else {
            Err(answer.lines().next().unwrap().to_owned())
        }
    }

    /// One short binary frame, under a mask of nothing.
    async fn send(&mut self, bytes: &[u8]) {
        let length = u8::try_from(bytes.len()).unwrap();
        let head = [0x82, 0x80 | length, 0, 0, 0, 0];
        self.0.write_all(&[&head, bytes].concat()).await.unwrap();
    }

    /// The next short frame: its kind and body.
    async fn next(&mut self) -> (u8, Vec<u8>) {
        let kind = self.0.read_u8().await.unwrap() & 0x0f;
        let length = usize::from(self.0.read_u8().await.unwrap());
        assert!(length < 126, "a short frame");
        let mut body = vec![0; length];
        self.0.read_exact(&mut body).await.unwrap();
        (kind, body)
    }

    /// Everything until the bytes are `wanted`.
    async fn hears(&mut self, wanted: &[u8]) {
        let mut all = Vec::new();
        while all.len() < wanted.len() {
            let (kind, body) = self.next().await;
            assert_eq!(kind, 2, "{body:?}");
            all.extend(body);
        }
        assert_eq!(all, wanted);
    }
}

/// "at a port opened for this one view, under a name nobody can guess, taken once"
#[tokio::test]
async fn a_screen_is_seen_through_its_one_port_and_by_its_one_client() {
    let home = tempfile::TempDir::new().unwrap();
    let twin = plays(home.path(), &json!([]));
    let door = Door::open().await.unwrap();
    let url = door.url();
    let serving = tokio::spawn(async move { door.serve(&twin, &id("phone")).await });

    let refused = Client::open(&url, Some("guess")).await.err();
    assert_eq!(refused.as_deref(), Some("HTTP/1.1 404 Not Found"));
    let mut client = Client::open(&url, None).await.unwrap();
    client.hears(b"on").await;
    client.send(b"touch").await;
    client.hears(b"touch").await;
    let host = url.strip_prefix("ws://").unwrap().split_once('/').unwrap();
    assert!(TcpStream::connect(host.0).await.is_err(), "taken once");

    // The client gone, the view is over.
    drop(client);
    let why = tokio::time::timeout(std::time::Duration::from_secs(10), serving).await;
    assert_eq!(why.unwrap().unwrap(), None);
}

/// "a view that cannot begin says why on standard error": the client is told it.
#[tokio::test]
async fn a_view_that_shows_nothing_says_why() {
    let home = tempfile::TempDir::new().unwrap();
    let twin = plays(home.path(), &json!([]));
    let door = Door::open().await.unwrap();
    let url = door.url();
    let serving = tokio::spawn(async move { door.serve(&twin, &id("nobody")).await });
    let mut client = Client::open(&url, None).await.unwrap();
    let (kind, body) = client.next().await;
    assert_eq!(kind, 8);
    assert_eq!(
        body,
        [&4502_u16.to_be_bytes()[..], b"no twin named nobody"].concat()
    );
    assert_eq!(
        serving.await.unwrap().as_deref(),
        Some("no twin named nobody")
    );
}

/// A port nobody takes closes by itself.
#[tokio::test(start_paused = true)]
async fn a_port_not_taken_is_closed_in_time() {
    let twin = Twin::new(BTreeMap::new(), std::path::PathBuf::new());
    let door = Door::open().await.unwrap();
    let started = tokio::time::Instant::now();
    let why = door.serve(&twin, &id("phone")).await;
    assert_eq!(why.as_deref(), Some("nobody came for the screen"));
    assert_eq!(started.elapsed().as_secs(), 10);
}
