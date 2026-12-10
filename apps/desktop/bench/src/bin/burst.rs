//! How a terminal keeps up with a burst of output: `seq 1 100000` run in a terminal, and the
//! frames a view takes while it prints, woken by the terminal as the app's view is, until the
//! frame says the program ended: a terminal of localixd's over its socket (a `serve` in a folder of
//! the bench's own, whose granted shell runs `seq`), through the app's client and `Session`, as
//! every terminal of the app is. It needs the daemon's binary: `LOCALIXD_BIN=<localixd>`; without
//! one it is said unmeasured.
//!
//! Writes `burst.json` and `burst.md` (`results/`, or `target/smoke/` with `--quick`): the
//! frames taken, the seconds from the open to the end, and the frames a second.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, sync_channel};
use std::time::{Duration, Instant};

use localix_code::surface::{Frame, Surface};
use localix_code::terminal::daemon::Client;
use localix_code::terminal::{Opening, Session};
use localix_code_bench::Run;
use localix_code_bench::report::publish;
use serde_json::{Value, json};

/// How long the burst may take before the run is called failed.
const MOST: Duration = Duration::from_secs(60);

/// The program run: numbered lines, as fast as a pipe takes them.
fn program(run: Run) -> String {
    let lines = match run {
        Run::Full => 100_000,
        Run::Smoke => 10_000,
    };
    format!("/usr/bin/seq 1 {lines}")
}

/// A wake and what hears it: one owed is enough, as each frame is the whole screen.
fn woken() -> (Arc<dyn Fn() + Send + Sync>, Receiver<()>) {
    let (wake, wakes) = sync_channel(1);
    (
        Arc::new(move || {
            let _ = wake.try_send(());
        }),
        wakes,
    )
}

/// Frames taken from `surface` as it wakes, until one says the program ended; the count and the
/// time since `started`.
fn watch(surface: &dyn Surface, wakes: &Receiver<()>, started: Instant) -> Result<Value, String> {
    let mut frame = Frame::default();
    let mut frames = 0u64;
    let until = started + MOST;
    loop {
        if surface.frame(&mut frame, false) {
            frames += 1;
            if frame.ended.is_some() {
                let seconds = started.elapsed().as_secs_f64();
                return Ok(json!({ "frames": frames, "seconds": seconds,
                    "fps": frames as f64 / seconds }));
            }
        }
        let left = until.saturating_duration_since(Instant::now());
        if wakes.recv_timeout(left).is_err() {
            return Err(format!("the program had not ended after {frames} frames"));
        }
    }
}

/// `localixd verb` for the daemon whose folder is `home`, with nothing of the person's.
fn localixd(localixd: &Path, home: &Path, verb: &str) -> Command {
    let mut command = Command::new(localixd);
    command.arg(verb).env_clear().env("LOCALIXD_HOME", home).env("HOME", home);
    command.env("PATH", "/usr/bin:/bin").env("TERM", "xterm-256color");
    command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    command
}

/// A `serve` of `localixd` whose folder is `home`, its `local` granted a shell that runs the
/// program: `acp` with nothing to say starts one in the background and ends once it listens.
fn serve(bin: &Path, home: &Path, run: Run) -> Result<(), String> {
    std::fs::create_dir_all(home).map_err(|why| why.to_string())?;
    let grant = "[devices.local]\nprofile = \"owner\"\nallow = [\"terminals.shell\"]\n";
    std::fs::write(home.join("access.toml"), grant).map_err(|why| why.to_string())?;
    let shell = home.join("shell");
    let script = format!("#!/bin/sh\nexec {}\n", program(run));
    std::fs::write(&shell, script).map_err(|why| why.to_string())?;
    std::fs::set_permissions(&shell, std::os::unix::fs::PermissionsExt::from_mode(0o755))
        .map_err(|why| why.to_string())?;
    let started = (localixd(bin, home, "acp").env("SHELL", &shell).spawn())
        .and_then(|mut child| child.wait())
        .map_err(|why| why.to_string())?;
    match started.success() {
        true => Ok(()),
        false => Err(format!("localixd acp: {started}")),
    }
}

/// The daemon's path: a terminal of a `serve` of `localixd` started for the run.
fn daemon(run: Run, bin: &Path, folder: &Path) -> Result<Value, String> {
    let home = &folder.join("lxd");
    serve(bin, home, run)?;
    let measured = (|| {
        let client = Client::new(home.join("daemon.sock"), Arc::new(|| Err("not started".into())));
        let started = Instant::now();
        let opening = Opening { command: "", dir: folder, before: "", env: None };
        let surface = Session::open(&client, &opening).map_err(|why| why.to_string())?;
        let (wake, wakes) = woken();
        surface.on_changed(move || wake());
        watch(&surface, &wakes, started)
    })();
    let _ = localixd(bin, home, "stop").spawn().and_then(|mut child| child.wait());
    measured
}

fn path(name: &str, measured: Result<Value, String>) -> Value {
    match measured {
        Ok(mut value) => {
            value["name"] = json!(name);
            value
        }
        Err(why) => json!({ "name": name, "unmeasured": why }),
    }
}

fn row(path: &Value) -> String {
    let name = path["name"].as_str().unwrap_or("?");
    match path["unmeasured"].as_str() {
        Some(why) => format!("| {name} | – | – | – | {why} |\n"),
        None => format!(
            "| {name} | {} | {:.2} | {:.0} | |\n",
            path["frames"],
            path["seconds"].as_f64().unwrap_or(f64::NAN),
            path["fps"].as_f64().unwrap_or(f64::NAN),
        ),
    }
}

fn main() {
    let run = Run::from_args();
    let folder = std::env::temp_dir().join(format!("localix-code-burst-{}", std::process::id()));
    let _ = std::fs::create_dir_all(&folder);
    let daemon = match std::env::var_os("LOCALIXD_BIN").map(PathBuf::from) {
        Some(localixd) => path("daemon", daemon(run, &localixd, &folder)),
        None => path("daemon", Err("LOCALIXD_BIN not given".into())),
    };
    let _ = std::fs::remove_dir_all(&folder);
    let mut markdown =
        String::from("| Path | Frames | Seconds | Frames/s | |\n| --- | --: | --: | --: | --- |\n");
    markdown.push_str(&row(&daemon));
    publish(run, "burst", &json!({ "program": program(run), "paths": [daemon] }), &markdown);
}
