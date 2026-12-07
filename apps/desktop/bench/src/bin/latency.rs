//! How long a key takes to show: from a character handed to a terminal's surface to the first
//! frame that shows its echo (the cursor moved on), as a view takes its frames (`Surface::frame`,
//! woken by the terminal). Two paths, the same program: the app's own session (`cat` in its own
//! pty and core), and a terminal of localixd's over its socket (a `serve` in a folder of the
//! bench's own, whose granted shell is `cat`), through the app's client and `DaemonSurface`.
//! The daemon's path needs its binary: `LOCALIXD_BIN=<localixd>`; without one it is said
//! unmeasured, and `check` holds that against the rule.
//!
//! Writes `latency.json` and `latency.md` (`results/`, or `target/smoke/` with `--quick`), held to
//! `budgets.json`'s `keystroke-frame`.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, sync_channel};
use std::time::{Duration, Instant};

use localix_code::surface::{Frame, Surface};
use localix_code::terminal::Session;
use localix_code::terminal::daemon::{Client, DaemonSurface};
use localix_code_bench::Run;
use localix_code_bench::report::publish;
use serde_json::{Value, json};

/// How long one key may take to show before the run is called failed.
const MOST: Duration = Duration::from_secs(5);
/// Keys typed on a line before it is ended, so the cursor always has room to move on.
const LINE: usize = 60;
/// The pause before each key, as a fast typist leaves (about 1,200 keys a minute): a key typed
/// the instant the last one showed would wait out the pacing of a terminal's wakes, which a
/// person never meets.
const GAP: Duration = Duration::from_millis(50);

/// A surface, and what wakes when it has something new to draw.
struct Watched<S> {
    surface: S,
    wakes: Receiver<()>,
    frame: Frame,
}

impl<S: Surface> Watched<S> {
    /// Waits until a frame shows the cursor where `wanted` says; where it is then.
    fn until(
        &mut self,
        wanted: impl Fn(Option<(u16, u16)>) -> bool,
    ) -> Result<Option<(u16, u16)>, String> {
        let until = Instant::now() + MOST;
        loop {
            if self.surface.frame(&mut self.frame, false) && wanted(self.frame.cursor.at) {
                return Ok(self.frame.cursor.at);
            }
            let left = until.saturating_duration_since(Instant::now());
            if self.wakes.recv_timeout(left).is_err() {
                let at = self.frame.cursor.at;
                return Err(format!("no frame showed the key (the cursor at {at:?})"));
            }
        }
    }

    /// The time each of `keys` characters took to show.
    fn measure(&mut self, keys: usize) -> Result<Vec<Duration>, String> {
        // The program is up once it has drawn anything; the first frame is the whole screen.
        let mut at = self.until(|_| true)?;
        let mut times = Vec::with_capacity(keys);
        for typed in 0..keys {
            if typed > 0 && typed % LINE == 0 {
                self.surface.text("\r");
                at = self.until(|now| now != at)?;
            }
            std::thread::sleep(GAP);
            // What shows by now is where the key starts from: nothing typed is still on its way.
            while self.wakes.try_recv().is_ok() {}
            if self.surface.frame(&mut self.frame, false) {
                at = self.frame.cursor.at;
            }
            let echoed = at.map(|(x, y)| (x + 1, y));
            let key = char::from(b'a' + u8::try_from(typed % 26).unwrap_or(0));
            let started = Instant::now();
            self.surface.text(&key.to_string());
            at = (self.until(|now| now == echoed))
                .map_err(|why| format!("key {typed} from {at:?}: {why}"))?;
            times.push(started.elapsed());
        }
        Ok(times)
    }
}

/// A wake and what hears it: one owed is enough, as each looks at the whole frame.
fn woken() -> (Arc<dyn Fn() + Send + Sync>, Receiver<()>) {
    let (wake, wakes) = sync_channel(1);
    (
        Arc::new(move || {
            let _ = wake.try_send(());
        }),
        wakes,
    )
}

/// The app's own path: `cat` in a session of its own.
fn own(keys: usize, folder: &Path) -> Result<Vec<Duration>, String> {
    let session = Session::start("/bin/cat", folder, None, None).map_err(|why| why.to_string())?;
    let (wake, wakes) = woken();
    session.on_changed(move || wake());
    let mut watched = Watched {
        surface: session,
        wakes,
        frame: Frame::default(),
    };
    let times = watched.measure(keys);
    watched.surface.close();
    times
}

/// `localixd verb` for the daemon whose folder is `home`, with nothing of the person's.
fn localixd(localixd: &Path, home: &Path, verb: &str) -> Command {
    let mut command = Command::new(localixd);
    command.arg(verb).env_clear().env("LOCALIXD_HOME", home).env("HOME", home);
    command.env("PATH", "/usr/bin:/bin").env("TERM", "xterm-256color");
    command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    command
}

/// A `serve` of `localixd` whose folder is `home`, its `local` granted a shell that is `cat`:
/// `acp` with nothing to say starts one in the background and ends once it listens.
fn serve(bin: &Path, home: &Path) -> Result<(), String> {
    std::fs::create_dir_all(home).map_err(|why| why.to_string())?;
    // The grant `localixd devices allow local terminals.shell` writes.
    let grant = "[devices.local]\nprofile = \"owner\"\nallow = [\"terminals.shell\"]\n";
    std::fs::write(home.join("access.toml"), grant).map_err(|why| why.to_string())?;
    let shell = home.join("shell");
    std::fs::write(&shell, "#!/bin/sh\nexec /bin/cat\n").map_err(|why| why.to_string())?;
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

/// The daemon's path: a terminal of a `serve` of `localixd` started for the run, its folder in
/// `folder` and its shell opened in `folder` itself (never in the daemon's own folder).
fn daemon(keys: usize, bin: &Path, folder: &Path) -> Result<Vec<Duration>, String> {
    let home = &folder.join("lxd");
    serve(bin, home)?;
    let measured = (|| {
        let client = Client::new(home.join("daemon.sock"), Arc::new(|| Err("not started".into())));
        let surface = DaemonSurface::open(&client, folder, (120, 40))?;
        let (wake, wakes) = woken();
        surface.on_changed(move || wake());
        Watched { surface, wakes, frame: Frame::default() }.measure(keys)
    })();
    let _ = localixd(bin, home, "stop").spawn().and_then(|mut child| child.wait());
    measured
}

/// Milliseconds at the `share` of `sorted`.
fn at(sorted: &[Duration], share: f64) -> f64 {
    let place = ((sorted.len() as f64 - 1.0) * share).round() as usize;
    sorted
        .get(place)
        .map_or(f64::NAN, |time| time.as_secs_f64() * 1000.0)
}

fn path(name: &str, measured: Result<Vec<Duration>, String>) -> Value {
    match measured {
        Ok(mut times) => {
            times.sort();
            json!({ "name": name, "keys": times.len(), "medianMs": at(&times, 0.5),
                "p99Ms": at(&times, 0.99), "maxMs": at(&times, 1.0) })
        }
        Err(why) => json!({ "name": name, "unmeasured": why }),
    }
}

fn row(path: &Value) -> String {
    let ms = |key: &str| {
        path[key]
            .as_f64()
            .map_or("–".into(), |ms| format!("{ms:.2}"))
    };
    match path["unmeasured"].as_str() {
        Some(why) => format!(
            "| {} | – | – | – | {why} |\n",
            path["name"].as_str().unwrap_or("?")
        ),
        None => format!(
            "| {} | {} | {} | {} | {} keys |\n",
            path["name"].as_str().unwrap_or("?"),
            ms("medianMs"),
            ms("p99Ms"),
            ms("maxMs"),
            path["keys"]
        ),
    }
}

fn main() {
    let run = Run::from_args();
    let keys = match run {
        Run::Full => 500,
        Run::Smoke => 40,
    };
    let folder = std::env::temp_dir().join(format!("localix-code-latency-{}", std::process::id()));
    let _ = std::fs::create_dir_all(&folder);
    let own = path("session", own(keys, &folder));
    let daemon = match std::env::var_os("LOCALIXD_BIN").map(PathBuf::from) {
        Some(localixd) => path("daemon", daemon(keys, &localixd, &folder)),
        None => path("daemon", Err("LOCALIXD_BIN not given".into())),
    };
    let _ = std::fs::remove_dir_all(&folder);
    let mut markdown =
        String::from("| Path | Median ms | p99 ms | Max ms | |\n| --- | --: | --: | --: | --- |\n");
    markdown.push_str(&row(&own));
    markdown.push_str(&row(&daemon));
    publish(
        run,
        "latency",
        &json!({ "paths": [own, daemon] }),
        &markdown,
    );
}
