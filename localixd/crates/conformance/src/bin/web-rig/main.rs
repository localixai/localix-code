//! `web-rig`: a real daemon behind the relay (Localix Code's own, in the process) and the fake
//! issuer, for a real browser's tests (TERM-118's checkpoints,
//! `apps/web/tests/e2e/rig/relay-*.e2e.test.ts`).
//!
//! ```text
//! web-rig --daemon <localixd> --origin <the page's origin>
//! ```
//!
//! It starts the relay and the issuer on loopback ports, a daemon's `serve` in a fresh folder,
//! signs it in and waits until it is linked and trusted, lets the page's origin in, and prints
//! one line, `{"ready":{"relay","account","machine","token","local"}}`: the token is the issuer's
//! for `localix-web`, the same account; `local` the daemon's own port for a page's stream with no
//! relay between (`ws://127.0.0.1:<port>/v1/local`). `WEB_RIG_NAME` names the account's person
//! (the profile's `name`, a test's own unless set), for a picture of the page. Then it reads one
//! command a line on stdin and answers each with one line on stdout:
//!
//! - the machine's trust: `{"requests":{}}` (waits until the machine lists one request ready, as
//!   a person running `devices requests` sees it), `{"approve":"<code>"}` (the new device given
//!   the role `owner` here in the same act; `"role":"<profile>"` another, `"role":null` none),
//!   `{"deny":"<id>"}`, `{"remove":"<device id>"}`;
//! - `{"logged":{}}`: every line the machine's `serve` logged so far; `{"accessLog":{}}`, its
//!   `access.log` (each device that connected, and which way);
//! - the relay: `{"log":{}}` (the log's length), `{"token":{}}` (a fresh token;
//!   `{"token":"<account>"}` one for another account), `{"lie":"rollback:<n>"|"fork"|
//!   "swallow_done"|"keep_removed"|"none"}` (what it tells from now on, [`Lie`]), and the barrier
//!   on a handshake's answer, `{"holdAnswer":{}}`, `{"answerHeld":{}}`, `{"releaseAnswer":{}}`
//!   (`hold.rs`); `{"dropAll":<code>}` (every socket closed, as a relay down for a moment) and
//!   `{"waitLinked":{}}` (until the machine's link is open again);
//! - a local client on the machine itself (`local.rs`): `{"openProject":"<folder>"}`,
//!   `{"createWork":{"root","title"}}`, `{"updateWork":{"workId","revision",…}}`,
//!   `{"getWork":"<id>"}`, `{"call":{"method","params"}}`, `{"writeFile":{"root","path","text"}}`,
//!   `{"git":{"root","args":[…]}}`, `{"closeLocal":{}}`, `{"reopenLocal":{}}`;
//! - `{"access":null}` reads the machine's `access.toml`, `{"access":"<text>"}` writes it whole,
//!   as a person editing it by hand (a shell granted to a device by name, a grant narrowed);
//! - a second machine of the account (`second.rs`): `{"addMachine":{}}`, then
//!   `{"second":[<args>]}`, a command of the daemon's run in it, and `{"secondFolder":"<name>"}`,
//!   a folder made in its work folder (its real path);
//! - `{"restart":{}}`: the machine's `serve` is told to end, as a restart of the computer does,
//!   and started again on the same folder (its agent keeps its sessions in a file, as the agents
//!   people run do); answered once its link is open again;
//! - `{"stop":{}}`. Stdin's end stops it too; every process it started ends with it.
//!
//! Nothing it prints is a secret of anything real: every key and token is a test's.

mod hold;
mod lie;
mod local;
mod second;

use hold::Hold;
use lie::lie_of;
use local::Local;
use localixd_conformance::issuer::{self, Served, web_token};
use localixd_conformance::serve::{self, Admission, Linked, Serve};
use localixd_conformance::{Failure, Home, Options, Relay};
use second::{First, Second};
use serde_json::{Value, json};
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::time::Duration;

/// How long the rig waits for the daemon to link, a request to be listed, a log to grow.
const WITHIN: Duration = Duration::from_secs(20);
/// How long the issuer holds a sign-in open.
const HOLD: Duration = Duration::from_secs(5);
/// How long a page's token lasts.
const TOKEN_S: u64 = 600;

/// What the rig runs, kept to its end: the daemon is stopped before its folder goes.
struct Rig {
    daemon: PathBuf,
    relay: Relay,
    issuer: Served,
    serve: Option<Serve>,
    second: Option<Second>,
    hold: Hold,
    /// The links dialled before the last `dropAll`.
    dialled: usize,
    home: Home,
    account: String,
    tokens: u64,
    local: Local,
}

fn args() -> Result<(PathBuf, String), Failure> {
    let given: Vec<String> = std::env::args().skip(1).collect();
    let value = |flag: &str| {
        given
            .iter()
            .position(|arg| arg == flag)
            .and_then(|at| given.get(at + 1).cloned())
            .ok_or_else(|| {
                Failure(format!(
                    "{flag} is missing: web-rig --daemon <localixd> --origin <origin>"
                ))
            })
    };
    Ok((PathBuf::from(value("--daemon")?), value("--origin")?))
}

impl Rig {
    fn start(daemon: &Path, origin: &str) -> Result<(Self, Value), Failure> {
        let issuer = issuer::serve(HOLD)?;
        // A picture of the page names its person as a person (`WEB_RIG_NAME`), not as a test.
        if let Ok(name) = std::env::var("WEB_RIG_NAME") {
            issuer.with(move |fake| fake.named(&name));
        }
        let relay = Relay::start(&Options::new(issuer.url()).web(origin))?;
        let home = Home::new();
        let port = serve::free_port()?;
        let linked = Linked {
            tcp: Some(port),
            ..Linked::by(Admission::Log)
        };
        serve::write_relay(&home, issuer.url(), &relay.url(), &linked)?;
        (home.agent_keeps_sessions(""))
            .map_err(|error| Failure(format!("harnesses.toml: {error}")))?;
        let started = Serve::start(daemon, &home)?;
        serve::sign_in(daemon, &home, &issuer)?;
        relay.wait_link(1, WITHIN)?;
        relay.wait_trusted(1, WITHIN)?;
        let dials = relay.dials();
        let account = dials
            .iter()
            .find(|dial| dial.path == "/v1/link")
            .and_then(|dial| dial.account.clone())
            .ok_or_else(|| Failure("the machine never dialled its link".into()))?;
        let mut rig = Self {
            daemon: daemon.into(),
            relay,
            issuer,
            serve: Some(started),
            second: None,
            hold: Hold::default(),
            dialled: 0,
            home,
            account,
            tokens: 0,
            local: Local::new(daemon),
        };
        let machine = serve::device(daemon, &rig.home)?;
        let ready = json!({ "ready": {
            "relay": rig.relay.url(), "account": rig.account, "machine": machine, "token": rig.token(),
            "local": format!("ws://127.0.0.1:{port}/v1/local"),
        }});
        Ok((rig, ready))
    }

    fn run(&self, args: &[&str]) -> Result<serve::Ran, Failure> {
        serve::run(&self.daemon, &self.home, args)
    }

    fn token(&mut self) -> String {
        let account = self.account.clone();
        self.token_for(&account)
    }

    /// A page's token for `account`: the rig's, or another the issuer vouches for alike.
    fn token_for(&mut self, account: &str) -> String {
        self.tokens += 1;
        web_token(
            self.relay.issuer(),
            &self.relay.url(),
            account,
            TOKEN_S,
            self.tokens,
        )
    }

    /// The second machine joined to the account: its device id.
    fn add_machine(&mut self) -> Result<Value, Failure> {
        let (second, device) = Second::join(&self.daemon, &self.issuer, &self.relay.url(), &*self)?;
        self.second = Some(second);
        Ok(json!(device))
    }

    /// A folder in the second machine's work folder, once it joined.
    fn second_folder(&self, name: &str) -> Result<Value, Failure> {
        let second = (self.second.as_ref()).ok_or_else(|| Failure("no second machine".into()))?;
        second.folder(name)
    }

    /// One of the second machine's commands, once it joined.
    fn on_second(&self, args: &Value) -> Result<Value, Failure> {
        let second = (self.second.as_ref()).ok_or_else(|| Failure("no second machine".into()))?;
        let args: Vec<&str> = (args.as_array().into_iter().flatten())
            .filter_map(Value::as_str)
            .collect();
        second.command(&self.daemon, &args)
    }
}

impl First for Rig {
    /// The machine's requests once one is ready to approve.
    fn requests(&self) -> Result<Value, Failure> {
        let (mut last, mut said) = (Value::Null, String::new());
        let listed = serve::eventually(WITHIN, || {
            let ran = self.run(&["devices", "requests", "--json"]);
            said = format!("{ran:?}");
            last = ran
                .ok()
                .and_then(|ran| serde_json::from_str(&ran.stdout).ok())
                .unwrap_or(Value::Null);
            last["requests"]
                .as_array()
                .is_some_and(|all| all.iter().any(|one| one["ready"] == true))
        });
        if listed {
            Ok(last)
        } else {
            // What the pages reached of the relay: a socket never opened, refused or closed.
            let mut dials = self.relay.dials();
            dials.retain(|dial| dial.path == "/v1/enroll");
            Err(self.failed(&format!(
                "no request ready: {said}; the pages' sockets: {dials:?}"
            )))
        }
    }

    /// A command of the daemon's, answered with its exit code and what it printed.
    fn command(&self, args: &[&str]) -> Result<Value, Failure> {
        Ok(self.run(args)?.json())
    }
}

impl Rig {
    /// `devices approve <code>`, the new device given `role` on this machine: `owner` when the
    /// command names none, as a person approving their own browser does; none for `null`.
    fn approve(&self, code: &str, role: Option<&Value>) -> Result<Value, Failure> {
        let role = match role {
            None => Some("owner"),
            Some(given) => given.as_str(),
        };
        let mut args = vec!["devices", "approve", code];
        match role {
            Some(role) => args.extend(["--profile", role]),
            None => args.push("--no-role"),
        }
        self.command(&args)
    }

    /// The machine's `access.toml` as the person edits it by hand: read (`null`), or written whole
    /// (a string), which the daemon's watch of it takes as any edit.
    fn access(&self, arg: &Value) -> Result<Value, Failure> {
        let path = self.home.path().join("access.toml");
        let failed = |error: std::io::Error| Failure(format!("access.toml: {error}"));
        match arg.as_str() {
            Some(text) => std::fs::write(&path, text)
                .map_err(failed)
                .map(|()| json!({})),
            None => std::fs::read_to_string(&path)
                .map_err(failed)
                .map(Value::from),
        }
    }

    /// The machine's `serve` told to end and started again, its link open.
    fn restart(&mut self) -> Result<Value, Failure> {
        self.dialled = self.relay.links_dialled();
        // The local client's connection ends with the daemon it was to.
        self.local = Local::new(&self.daemon);
        self.serve = None;
        self.serve = Some(Serve::start(&self.daemon, &self.home)?);
        self.wait_linked()
    }

    /// Waits until the machine's link is open again after the last time its sockets closed.
    fn wait_linked(&self) -> Result<Value, Failure> {
        self.relay.wait_link(self.dialled + 1, WITHIN)?;
        self.relay.wait_open(1, WITHIN)?;
        Ok(json!({}))
    }

    /// A failure with the daemon's own last log lines, when it runs.
    fn failed(&self, why: &str) -> Failure {
        self.serve
            .as_ref()
            .map_or_else(|| Failure(why.into()), |serve| serve.failed(why))
    }

    fn answer(&mut self, line: &str) -> Result<Option<Value>, Failure> {
        let asked: Value =
            serde_json::from_str(line).map_err(|error| Failure(format!("{line}: {error}")))?;
        let Some((name, arg)) = asked.as_object().and_then(|object| object.iter().next()) else {
            return Err(Failure(format!("not a command: {line}")));
        };
        if let Some(said) = self.local.answer(&self.home, name, arg)? {
            return Ok(Some(said));
        }
        let text = arg.as_str().unwrap_or_default();
        let said = match name.as_str() {
            "requests" => json!({ "requests": self.requests()? }),
            "approve" => json!({ "approve": self.approve(text, asked.get("role"))? }),
            "deny" => json!({ "deny": self.command(&["devices", "deny", text])? }),
            "remove" => json!({ "remove": self.command(&["devices", "remove", text])? }),
            "log" => json!({ "log": self.relay.log_seq(&self.account) }),
            "logged" => json!({ "logged": self.serve.as_ref().map(Serve::logged) }),
            "accessLog" => {
                let said = std::fs::read_to_string(self.home.path().join("access.log"));
                json!({ "accessLog": said.unwrap_or_default() })
            }
            "token" if text.is_empty() => json!({ "token": self.token() }),
            "token" => json!({ "token": self.token_for(text) }),
            "addMachine" => json!({ "addMachine": self.add_machine()? }),
            "access" => json!({ "access": self.access(arg)? }),
            "second" => json!({ "second": self.on_second(arg)? }),
            "secondFolder" => json!({ "secondFolder": self.second_folder(text)? }),
            "dropAll" => {
                let code = arg
                    .as_u64()
                    .and_then(|code| u16::try_from(code).ok())
                    .unwrap_or(1012);
                // The machine dials its link again: the next wait is for that dial, not the one
                // the close has not reached yet.
                self.dialled = self.relay.links_dialled();
                self.relay.close_all(code);
                json!({ "dropAll": code })
            }
            "waitLinked" => json!({ "waitLinked": self.wait_linked()? }),
            "restart" => json!({ "restart": self.restart()? }),
            "holdAnswer" => {
                self.hold.set(&self.relay);
                json!({ "holdAnswer": {} })
            }
            "answerHeld" => {
                self.hold.wait(WITHIN)?;
                json!({ "answerHeld": {} })
            }
            "releaseAnswer" => {
                self.hold.release(&self.relay)?;
                json!({ "releaseAnswer": {} })
            }
            "lie" => {
                self.relay.lie(lie_of(text)?);
                json!({ "lie": text })
            }
            "stop" => return Ok(None),
            other => return Err(Failure(format!("no command {other}"))),
        };
        Ok(Some(said))
    }
}

fn say(value: &Value) -> bool {
    let mut out = std::io::stdout().lock();
    writeln!(out, "{value}").and_then(|()| out.flush()).is_ok()
}

fn main() -> ExitCode {
    let started = args().and_then(|(daemon, origin)| Rig::start(&daemon, &origin));
    let (mut rig, ready) = match started {
        Ok(started) => started,
        Err(Failure(why)) => {
            say(&json!({ "failed": why }));
            return ExitCode::from(2);
        }
    };
    if !say(&ready) {
        return ExitCode::from(2);
    }
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        match rig.answer(&line) {
            Ok(Some(said)) => {
                if !say(&said) {
                    break;
                }
            }
            Ok(None) => break,
            Err(Failure(why)) => {
                if !say(&json!({ "failed": why })) {
                    break;
                }
            }
        }
    }
    // The daemons before their folders.
    rig.second = None;
    rig.serve = None;
    ExitCode::SUCCESS
}
