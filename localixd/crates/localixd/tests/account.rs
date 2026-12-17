//! The Localix Account as a person signs in (docs/account.md), black-box against the fake issuer
//! on a loopback port (`localixd-conformance`'s, which holds a device code's pending ask as the
//! server does): `localixd login --code` through a running `serve`, its changes told on the
//! socket, `account` and `logout` after; `localixd login` in a browser with no `serve` running,
//! the browser's answer at the daemon's own loopback port. `account.json` is the owner's alone.
//! Unix only: the file's mode is the claim.

#![cfg(unix)]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

use std::io::{Read as _, Write as _};
use std::os::unix::fs::PermissionsExt as _;
use std::process::Stdio;
use std::time::Duration;

use futures::{SinkExt as _, StreamExt as _};
use localixd_conformance::Home;
use localixd_conformance::issuer::{self, Served};
use localixd_transport::{CLIENT_MESSAGE_BYTES, LineSink, LineStream, Socket};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt as _, BufReader, Lines};
use tokio::process::{Child, ChildStdout, Command};

/// Far longer than any answer takes: a failure is a missing answer, never a slow machine.
const WITHIN: Duration = Duration::from_secs(30);

fn localixd(home: &Home, args: &[&str]) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_localixd"));
    command
        .args(args)
        .env("LOCALIXD_HOME", home.path())
        .env("LOCALIXD_LOG", "warn")
        .env("LOCALIXD_REGISTRY_URL", "file:///nonexistent/registry.json")
        .kill_on_drop(true);
    command
}

/// A folder whose daemon signs in with the fake issuer.
fn home_of(served: &Served) -> Home {
    let home = Home::new();
    let table = format!("[account]\nissuer = \"{}\"\n", served.url());
    home.settings(&table).unwrap();
    home
}

/// A command run to its end: its exit code and what it printed.
async fn ran(home: &Home, args: &[&str]) -> (i32, String) {
    let done = localixd(home, args).output();
    let out = tokio::time::timeout(WITHIN, done).await.unwrap().unwrap();
    let said = String::from_utf8_lossy(&out.stdout) + String::from_utf8_lossy(&out.stderr);
    (out.status.code().unwrap_or(-1), said.into_owned())
}

/// `login` started, its output read line by line.
fn login(home: &Home, args: &[&str]) -> (Child, Lines<BufReader<ChildStdout>>) {
    let mut child = localixd(home, args).stdout(Stdio::piped()).spawn().unwrap();
    let lines = BufReader::new(child.stdout.take().unwrap()).lines();
    (child, lines)
}

/// The first line `pick` takes something from.
async fn line<T>(lines: &mut Lines<BufReader<ChildStdout>>, pick: impl Fn(&str) -> Option<T>) -> T {
    let found = async {
        while let Some(line) = lines.next_line().await.unwrap() {
            if let Some(found) = pick(&line) {
                return found;
            }
        }
        panic!("login ended before the line");
    };
    tokio::time::timeout(WITHIN, found).await.unwrap()
}

/// A client of the socket, said `initialize` to with the extension.
struct Client {
    to: LineSink,
    from: LineStream,
    id: u64,
    /// Notifications that came while an answer was waited for, in order.
    heard: std::collections::VecDeque<Value>,
}

impl Client {
    async fn connect(home: &Home) -> Self {
        let socket = home.path().join("daemon.sock");
        let (to, from) = tokio::time::timeout(WITHIN, async {
            loop {
                if let Ok(pair) = Socket::connect(&socket, CLIENT_MESSAGE_BYTES).await {
                    return pair;
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        })
        .await
        .unwrap();
        let mut client = Self {
            to,
            from,
            id: 0,
            heard: std::collections::VecDeque::new(),
        };
        let hello = json!({ "protocolVersion": 2,
            "capabilities": { "_meta": localixd_contracts::meta::advertisement() },
            "info": { "name": "account-test", "version": "0" } });
        client.call("initialize", hello).await;
        client
    }

    async fn next(&mut self) -> Value {
        let line = tokio::time::timeout(WITHIN, self.from.next())
            .await
            .unwrap();
        serde_json::from_str(&line.unwrap().unwrap()).unwrap()
    }

    /// The answer to `method`: its result, or its error.
    async fn call(&mut self, method: &str, params: Value) -> Value {
        self.id += 1;
        let request =
            json!({ "jsonrpc": "2.0", "id": self.id, "method": method, "params": params });
        self.to.send(request.to_string()).await.unwrap();
        loop {
            let message = self.next().await;
            if message["id"] == self.id {
                return message.get("result").unwrap_or(&message["error"]).clone();
            }
            self.heard.push_back(message);
        }
    }

    /// The next `_ai.localix/auth/changed` that `what` holds of.
    async fn told(&mut self, what: impl Fn(&Value) -> bool) -> Value {
        loop {
            let message = match self.heard.pop_front() {
                Some(heard) => heard,
                None => self.next().await,
            };
            if message["method"] == "_ai.localix/auth/changed" && what(&message["params"]) {
                return message["params"].clone();
            }
        }
    }
}

fn private(home: &Home) -> Value {
    let path = home.path().join("account.json");
    let mode = std::fs::metadata(&path).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o600, "account.json is the owner's alone");
    serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_code_sign_in_through_serve_is_told_kept_shown_and_revoked() {
    let served = issuer::serve(Duration::from_secs(30)).unwrap();
    let home = home_of(&served);
    let _serve = localixd(&home, &["serve"]).spawn().unwrap();
    let mut client = Client::connect(&home).await;
    let status = client.call("_ai.localix/auth/status", json!({})).await;
    // Remote access is off until it is turned on, and no link is held (`docs/link.md`).
    let off = json!({ "state": "signedOut", "remote": "off", "link": "offline" });
    assert_eq!(status, off);

    // An attempt begun and cancelled on the socket: told as it begins and as it ends.
    let begun = client
        .call("_ai.localix/auth/begin", json!({ "how": "code" }))
        .await;
    let id = begun["attemptId"].clone();
    assert!(
        begun["url"].as_str().unwrap().starts_with(served.url()),
        "{begun}"
    );
    client.told(|now| now["attempt"]["attemptId"] == id).await;
    let cancelled = client
        .call("_ai.localix/auth/cancel", json!({ "attemptId": id }))
        .await;
    assert_eq!(cancelled, json!({}));
    let ended = client.told(|now| now["ended"]["attemptId"] == id).await;
    assert_eq!(ended["ended"]["why"], "cancelled");

    // `login --code` through the serve; the person approves on another device.
    let (mut child, mut lines) = login(&home, &["login", "--code"]);
    let code = line(&mut lines, |line| {
        line.strip_prefix("and enter the code ").map(str::to_owned)
    })
    .await;
    served.approve(&code);
    let signed = line(&mut lines, |line| {
        line.starts_with("Signed in as ").then(|| line.to_owned())
    })
    .await;
    assert_eq!(signed, format!("Signed in as {}.", issuer::EMAIL));
    assert!(
        tokio::time::timeout(WITHIN, child.wait())
            .await
            .unwrap()
            .unwrap()
            .success()
    );
    let told = client.told(|now| now["state"] == "signedIn").await;
    assert_eq!(told["account"]["email"], issuer::EMAIL);
    let kept = private(&home);
    assert!(kept["refreshToken"].is_string(), "{kept}");
    assert!(
        kept["dpopKey"].is_string(),
        "the key the grant is bound to, kept with it"
    );

    assert_eq!(
        ran(&home, &["account"]).await,
        (0, format!("Signed in as {}.\n", issuer::EMAIL))
    );
    let (code, said) = ran(&home, &["login"]).await;
    assert_eq!(code, 1, "{said}");
    assert!(
        said.contains(&format!("already signed in as {}", issuer::EMAIL)),
        "{said}"
    );
    assert_eq!(
        ran(&home, &["logout"]).await,
        (0, "Signed out.\n".to_owned())
    );
    assert!(!home.path().join("account.json").exists());
    assert_eq!(served.with(|issuer| issuer.live_refresh_tokens()), 0);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_browser_sign_in_with_no_serve_answers_at_its_own_port() {
    let served = issuer::serve(Duration::from_secs(30)).unwrap();
    let home = home_of(&served);
    assert_eq!(
        ran(&home, &["account"]).await,
        (0, "Not signed in. Run localixd login.\n".to_owned())
    );
    let (mut child, mut lines) = login(&home, &["login"]);
    let url = line(&mut lines, |line| {
        line.strip_prefix("  ").map(str::to_owned)
    })
    .await;
    let redirect = served.browser(&url).expect("the issuer's own address");
    let page = tokio::task::spawn_blocking(move || browse(&redirect))
        .await
        .unwrap();
    assert!(page.starts_with("HTTP/1.1 200"), "{page}");
    assert!(page.contains("content-type: text/html"), "{page}");
    assert!(page.contains("<h1>Signed in to Localix</h1>"), "{page}");
    assert!(
        page.contains("<p>You can close this tab and go back to Localix.</p>"),
        "{page}"
    );
    let signed = line(&mut lines, |line| {
        line.starts_with("Signed in as ").then(|| line.to_owned())
    })
    .await;
    assert_eq!(signed, format!("Signed in as {}.", issuer::EMAIL));
    assert!(
        tokio::time::timeout(WITHIN, child.wait())
            .await
            .unwrap()
            .unwrap()
            .success()
    );
    assert!(private(&home)["refreshToken"].is_string());
    assert_eq!(
        ran(&home, &["account"]).await,
        (0, format!("Signed in as {}.\n", issuer::EMAIL))
    );
}

/// The served issuer refuses the daemon's proof of its key (its signature, here): `login --code`
/// ends at once on the issuer's reason, never waits, and keeps nothing.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_refused_proof_ends_the_sign_in_with_its_reason() {
    let served = issuer::serve(Duration::from_secs(30)).unwrap();
    served.with(|issuer| issuer.break_proofs(Some(issuer::Break::Signature)));
    let home = home_of(&served);
    let (code, said) = ran(&home, &["login", "--code"]).await;
    assert_ne!(code, 0, "{said}");
    assert!(said.contains("invalid_dpop_proof"), "{said}");
    assert!(!home.path().join("account.json").exists());
}

/// A browser's `GET` of `url` (`http://127.0.0.1:<port>/…`): the whole answer.
fn browse(url: &str) -> String {
    let rest = url.strip_prefix("http://").unwrap();
    let (authority, path) = rest.split_at(rest.find('/').unwrap());
    let mut socket = std::net::TcpStream::connect(authority).unwrap();
    socket.set_read_timeout(Some(WITHIN)).unwrap();
    let request = format!("GET {path} HTTP/1.1\r\nHost: {authority}\r\n\r\n");
    socket.write_all(request.as_bytes()).unwrap();
    let mut answer = String::new();
    socket.read_to_string(&mut answer).unwrap();
    answer
}
