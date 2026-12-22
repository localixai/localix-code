//! A program of the daemon's under measurement: started in a [`Home`], its resident memory and
//! CPU time read from the system (`ps`), as from outside, and ended before the run goes on, so a
//! bench never leaves one behind.

use crate::Failure;
use crate::home::Home;
use std::ffi::OsString;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::sync_channel;
use std::time::{Duration, Instant};

/// How long a program may take to exit once it was asked to.
const EXIT_WITHIN: Duration = Duration::from_secs(20);

/// What the system says of a process at one moment.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Sample {
    /// Resident memory, in kibibytes.
    pub(crate) rss_kb: u64,
    /// CPU time used since it started (user and system), in milliseconds.
    pub(crate) cpu_ms: u64,
}

/// A running program and where its stderr goes.
#[derive(Debug)]
pub(crate) struct Program {
    child: Option<Child>,
    pid: u32,
    log: std::path::PathBuf,
}

impl Program {
    /// Starts `command` (the daemon's program and any arguments before its own) with `args` in
    /// `home`, its stdin and stdout piped, its stderr in the run's folder, and gives it with the
    /// moment it was spawned.
    pub(crate) fn start(
        command: &[OsString],
        args: &[&str],
        home: &Home,
    ) -> Result<(Self, Instant), Failure> {
        let (program, before) = command
            .split_first()
            .ok_or_else(|| Failure::new("no daemon command"))?;
        let log = home.log();
        let stderr = std::fs::File::create(&log).map_err(|e| Failure::io("daemon log", &e))?;
        let level = std::env::var("LOCALIXD_LOG").unwrap_or_else(|_unset| "warn".to_owned());
        let started = Instant::now();
        let child = Command::new(program)
            .args(before)
            .args(args)
            .env("LOCALIXD_HOME", home.daemon())
            .env("LOCALIXD_LOG", level)
            .env("LOCALIXD_REGISTRY_URL", "file:///nonexistent/registry.json")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(stderr)
            .spawn()
            .map_err(|e| Failure::io("the daemon did not start", &e))?;
        let program = Self {
            pid: child.id(),
            child: Some(child),
            log,
        };
        Ok((program, started))
    }

    /// Its running child, to take its pipes from.
    pub(crate) fn child(&mut self) -> Result<&mut Child, Failure> {
        self.child
            .as_mut()
            .ok_or_else(|| Failure::new("the program was ended"))
    }

    /// Its resident memory and CPU time now, as `ps` reads them.
    pub(crate) fn sample(&self) -> Result<Sample, Failure> {
        let out = Command::new("ps")
            .args(["-o", "rss=,time=", "-p", &self.pid.to_string()])
            .output()
            .map_err(|e| Failure::io("ps", &e))?;
        let text = String::from_utf8_lossy(&out.stdout);
        let mut fields = text.split_whitespace();
        let rss_kb = fields
            .next()
            .and_then(|field| field.parse().ok())
            .ok_or_else(|| self.ended("ps read no memory: the daemon is gone"))?;
        let cpu_ms = fields
            .next()
            .and_then(cpu_millis)
            .ok_or_else(|| Failure::new(format!("ps read no CPU time: {text}")))?;
        Ok(Sample { rss_kb, cpu_ms })
    }

    /// A failure that says what the program wrote on stderr last.
    pub(crate) fn ended(&self, why: &str) -> Failure {
        let log = std::fs::read_to_string(&self.log).unwrap_or_default();
        let tail: Vec<&str> = log.lines().rev().take(5).collect();
        Failure::new(format!("daemon {}: {why}; stderr: {tail:?}", self.pid))
    }

    /// Asks it to end (`SIGTERM`), for a program that does not end with its input.
    pub(crate) fn terminate(&self) {
        // One gone already has nothing to be asked.
        let _asked = Command::new("kill").arg(self.pid.to_string()).status();
    }
}

impl Drop for Program {
    /// Waits for the program, whose input was closed or which was asked to end; one still
    /// running after `EXIT_WITHIN` is killed.
    fn drop(&mut self) {
        let Some(mut child) = self.child.take() else {
            return;
        };
        drop(child.stdin.take());
        let (done, exited) = sync_channel(1);
        let waiting = std::thread::Builder::new()
            .name("daemon-wait".into())
            .spawn(move || {
                // A closed channel means the drop gave up waiting: nothing to tell.
                let _nobody_waits = done.send(child.wait().is_ok());
            });
        if waiting.is_ok() && exited.recv_timeout(EXIT_WITHIN).is_ok() {
            return;
        }
        // It did not end; the run's figures stand, and the process is ended for it.
        let _killed = Command::new("kill")
            .args(["-9", &self.pid.to_string()])
            .status();
    }
}

/// `ps`'s `time` (`[hh:]mm:ss.cc`) in milliseconds.
fn cpu_millis(field: &str) -> Option<u64> {
    let (rest, hundredths) = field.split_once('.')?;
    let mut seconds: u64 = 0;
    for part in rest.split(':') {
        seconds = seconds.checked_mul(60)?.checked_add(part.parse().ok()?)?;
    }
    let hundredths: u64 = hundredths.parse().ok()?;
    seconds.checked_mul(1000)?.checked_add(hundredths * 10)
}

#[cfg(test)]
mod tests {
    use super::cpu_millis;

    #[test]
    fn ps_time_reads_as_milliseconds() {
        assert_eq!(cpu_millis("0:00.01"), Some(10));
        assert_eq!(cpu_millis("1:02.50"), Some(62_500));
        assert_eq!(cpu_millis("1:00:00.00"), Some(3_600_000));
        assert_eq!(cpu_millis("nope"), None);
    }
}
