//! What a live run measures besides the wire: resident memory of the daemon and of the harness
//! processes it started (its descendants, by `ps`), the machine it ran on, and the moment, in UTC.
//! Each is read once at the moment the scenario names; nothing here waits or repeats.

use localixd_contracts::time::Timestamp;
use serde::Serialize;
use std::collections::BTreeMap;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

/// Resident memory at one moment.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rss {
    /// The daemon's, MiB.
    pub daemon_mib: f64,
    /// All its descendants' together (the harnesses and what they started), MiB.
    pub harnesses_mib: f64,
    /// How many descendants it has.
    pub harness_processes: u32,
}

/// The resident memory of `daemon` and of its descendants now; `None` when `ps` cannot say.
pub(crate) fn rss(daemon: u32) -> Option<Rss> {
    let output = Command::new("ps")
        .args(["-A", "-o", "pid=,ppid=,rss="])
        .output()
        .ok()?;
    let mut parent = BTreeMap::new();
    let mut kib = BTreeMap::new();
    for line in String::from_utf8_lossy(&output.stdout).lines() {
        let fields: Vec<u64> = line
            .split_whitespace()
            .filter_map(|field| field.parse().ok())
            .collect();
        if let [pid, ppid, resident] = fields[..] {
            parent.insert(pid, ppid);
            kib.insert(pid, resident);
        }
    }
    let daemon = u64::from(daemon);
    let own = *kib.get(&daemon)?;
    let descends = |mut pid: u64| {
        // A chain of parents ends at the root; the bound keeps a malformed table from looping.
        for _ in 0..64 {
            match parent.get(&pid) {
                Some(&up) if up == daemon => return true,
                Some(&up) if up != pid && up != 0 => pid = up,
                Some(_) | None => return false,
            }
        }
        false
    };
    let below: Vec<u64> = kib
        .iter()
        .filter(|(pid, _)| descends(**pid))
        .map(|(_, resident)| *resident)
        .collect();
    Some(Rss {
        daemon_mib: mib(own),
        harnesses_mib: mib(below.iter().sum()),
        harness_processes: u32::try_from(below.len()).unwrap_or(u32::MAX),
    })
}

/// KiB as MiB, to a thousandth.
fn mib(kib: u64) -> f64 {
    let thousandths = kib.saturating_mul(1000) / 1024;
    // Exact below 2^53 thousandths of a MiB, far beyond any machine's memory.
    #[expect(clippy::cast_precision_loss, reason = "exact below 2^53, see above")]
    let value = thousandths as f64 / 1000.0;
    value
}

/// The machine a run was on, as the bench's results name it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Machine {
    /// The operating system and its version.
    pub os: String,
    /// The kernel and its release (`uname -sr`).
    pub kernel: String,
    /// The processor.
    pub cpu: String,
    /// Logical cores.
    pub cores: usize,
    /// Memory, GiB.
    #[serde(rename = "memoryGiB")]
    pub memory_gib: u64,
}

/// This machine.
pub(crate) fn machine() -> Machine {
    let mac = cfg!(target_os = "macos");
    let os = if mac {
        format!("macOS {}", output("sw_vers", &["-productVersion"]))
    } else {
        file_field("/etc/os-release", "PRETTY_NAME=")
            .trim_matches('"')
            .to_owned()
    };
    let cpu = if mac {
        output("sysctl", &["-n", "machdep.cpu.brand_string"])
    } else {
        file_field("/proc/cpuinfo", "model name")
            .trim_start_matches([' ', '\t', ':'])
            .to_owned()
    };
    let bytes: u64 = if mac {
        output("sysctl", &["-n", "hw.memsize"]).parse().unwrap_or(0)
    } else {
        let kib = file_field("/proc/meminfo", "MemTotal:");
        let kib: u64 = kib
            .split_whitespace()
            .next()
            .and_then(|n| n.parse().ok())
            .unwrap_or(0);
        kib.saturating_mul(1024)
    };
    Machine {
        os,
        kernel: output("uname", &["-sr"]),
        cpu,
        cores: std::thread::available_parallelism().map_or(0, std::num::NonZero::get),
        memory_gib: bytes / (1 << 30),
    }
}

/// What `program` prints, trimmed; empty when it cannot run.
fn output(program: &str, args: &[&str]) -> String {
    Command::new(program)
        .args(args)
        .output()
        .map_or_default(|output| String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

/// The rest of the first line of `path` that starts with `prefix`; empty when there is none.
fn file_field(path: &str, prefix: &str) -> String {
    let text = std::fs::read_to_string(path).unwrap_or_default();
    text.lines()
        .find_map(|line| line.strip_prefix(prefix))
        .unwrap_or_default()
        .trim()
        .to_owned()
}

/// `now` in UTC: the moment as RFC 3339 (`2026-11-29T10:12:03Z`) and as a file's stamp
/// (`2026-11-29T1012`, as `benches/results/` names its files).
pub(crate) fn stamp(now: SystemTime) -> (String, String) {
    let millis = now.duration_since(UNIX_EPOCH).map_or(0, |since| {
        u64::try_from(since.as_millis()).unwrap_or(u64::MAX)
    });
    let at = Timestamp::capped(millis);
    let up_to = |end: usize| at.as_str().get(..end).unwrap_or_default();
    // To the second, and to the minute without its colon.
    (format!("{}Z", up_to(19)), up_to(16).replace(':', ""))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    /// The stamp of known moments: the epoch, a leap day, and the end of a year.
    #[test]
    fn the_stamp_is_the_utc_calendar() {
        let at = |seconds| stamp(UNIX_EPOCH + Duration::from_secs(seconds));
        assert_eq!(at(0).0, "1970-01-01T00:00:00Z");
        assert_eq!(at(951_825_600).0, "2000-02-29T12:00:00Z");
        assert_eq!(
            at(1_767_225_599),
            ("2025-12-31T23:59:59Z".into(), "2025-12-31T2359".into())
        );
    }

    /// This process's own memory reads as more than nothing; on Windows, which has no `ps`, it
    /// is not read (the live check measures memory on Unix alone for now).
    #[test]
    fn rss_reads_a_process_and_its_descendants() {
        if cfg!(windows) {
            assert!(rss(std::process::id()).is_none());
            return;
        }
        let own = rss(std::process::id()).unwrap();
        assert!(own.daemon_mib > 0.0);
    }
}
