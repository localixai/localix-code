//! The fake agent's terminal sign-in programs (`fake-agent --login …`), one for each way a real
//! harness's login ends, so signing in from any device is tested with no account and no network
//! beyond this machine's loopback:
//!
//! - `--login`: signs in at once.
//! - `--login --loopback` (`browser`): prints an authorize link whose return is this machine's
//!   loopback, and ends when that return comes as an HTTP request
//!   (`/callback?code=…&state=`[`STATE`]); it reads no input.
//! - `--login --device` (`device`): prints a verification link and [`USER_CODE`], and ends when
//!   the code is approved by a request to that link (`/device?user_code=…`), as a provider's page
//!   takes it from a person on any device.
//! - `--login --paste` (`paste`): prints a link, then reads the code pasted back ([`PASTED`]).
//!
//! Each first checks it runs as its definition says: its method's variable (`FAKE_LOGIN`) and
//! the definition's own (`FAKE_AGENT_AUTH`). Every value is synthetic.

use std::io::Write as _;

use tokio::io::{AsyncBufReadExt as _, AsyncReadExt as _, AsyncWriteExt as _, BufReader};
use tokio::net::{TcpListener, TcpStream};

use super::Ended;

/// The device flow's user code.
pub const USER_CODE: &str = "FAKE-2468";
/// The code the paste flow takes.
pub const PASTED: &str = "fake-pasted-1357";
/// The loopback flow's `state`, which its return must carry.
pub const STATE: &str = "fake-state";
/// The most bytes of a request's head read.
const HEAD_MOST: usize = 8 * 1024;

/// The sign-in program for `flow` (the arguments after `--login`), its variables read by `env`.
///
/// # Errors
/// Not run as its definition says, an unknown flow, or its loopback or its output failed.
pub async fn run(flow: &[String], env: &impl Fn(&str) -> Option<String>) -> Result<Ended, String> {
    let given = |key: &str| env(key).as_deref() == Some("1");
    if !(given("FAKE_LOGIN") && given("FAKE_AGENT_AUTH")) {
        return Err("--login: not run as the definition says".into());
    }
    match flow {
        [] => {}
        [flag] if flag == "--loopback" => {
            let (listener, port) = bound().await?;
            let back = format!("http%3A%2F%2F127.0.0.1%3A{port}%2Fcallback");
            say(&format!(
                "Open http://127.0.0.1:{port}/authorize?redirect_uri={back}&state={STATE}\r\nWaiting for the browser\r\n"
            ))?;
            served(&listener, |path| {
                path.starts_with("/callback?")
                    && path.contains("code=")
                    && path.contains(&format!("state={STATE}"))
            })
            .await?;
        }
        [flag] if flag == "--device" => {
            let (listener, port) = bound().await?;
            say(&format!(
                "Open http://127.0.0.1:{port}/device\r\nEnter the code {USER_CODE}\r\n"
            ))?;
            let approved = format!("/device?user_code={USER_CODE}");
            served(&listener, |path| path == approved).await?;
        }
        [flag] if flag == "--paste" => {
            say("Open https://example.com/authorize?state=fake and paste the code\r\nCode: ")?;
            let mut line = String::new();
            let mut input = BufReader::new(tokio::io::stdin());
            (input.read_line(&mut line).await).map_err(|error| format!("stdin: {error}"))?;
            if line.trim() != PASTED {
                say("\r\nThat code is not the one\r\n")?;
                return Ok(Ended::Failed);
            }
            say("\r\n")?;
        }
        _ => return Err(format!("--login: no such flow {flow:?}")),
    }
    say("signed in\r\n")?;
    Ok(Ended::Closed)
}

/// Writes `text` to its terminal at once.
fn say(text: &str) -> Result<(), String> {
    let mut out = std::io::stdout();
    (out.write_all(text.as_bytes()).and_then(|()| out.flush()))
        .map_err(|error| format!("stdout: {error}"))
}

/// A listener on a free loopback port, and the port.
async fn bound() -> Result<(TcpListener, u16), String> {
    let listener =
        (TcpListener::bind("127.0.0.1:0").await).map_err(|error| format!("loopback: {error}"))?;
    let port = (listener.local_addr())
        .map_err(|error| format!("loopback: {error}"))?
        .port();
    Ok((listener, port))
}

/// Answers requests until one whose path `ends` takes: `200` to it, `404` to any other.
async fn served(listener: &TcpListener, ends: impl Fn(&str) -> bool) -> Result<(), String> {
    loop {
        let (mut stream, _) = (listener.accept().await).map_err(|error| format!("{error}"))?;
        let path = path_of(&mut stream).await.unwrap_or_default();
        let done = ends(&path);
        let (status, body) = if done {
            ("200 OK", "signed in")
        } else {
            ("404 Not Found", "no")
        };
        let answer = format!(
            "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        // A client gone before the answer is not this program's failure.
        let _sent = stream.write_all(answer.as_bytes()).await;
        if done {
            return Ok(());
        }
    }
}

/// The path of the request `stream` carries: its head read up to [`HEAD_MOST`] bytes.
async fn path_of(stream: &mut TcpStream) -> Option<String> {
    let mut head = Vec::new();
    let mut chunk = [0_u8; 1024];
    while !head.windows(4).any(|end| end == b"\r\n\r\n") && head.len() < HEAD_MOST {
        let read = stream.read(&mut chunk).await.ok()?;
        if read == 0 {
            break;
        }
        head.extend_from_slice(chunk.get(..read)?);
    }
    let text = String::from_utf8_lossy(&head);
    let line = text.lines().next()?;
    line.split(' ').nth(1).map(str::to_owned)
}
