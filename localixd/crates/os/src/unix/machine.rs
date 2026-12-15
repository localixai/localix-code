//! [`Machine`] on Unix: Linux says the machine in `/proc` and `/etc` (`os-release`,
//! `machine-info`), macOS and the BSDs through `sysctl -n`, macOS the name its person gave it
//! through `scutil` and its own name in `SystemVersion.plist`; the zone's offset through `date`. A command is the system's own,
//! found on the system's folders alone, with nothing of the daemon's environment.

mod said;

use std::fs::File;
use std::io::Read as _;
use std::process::{Command, Stdio};

use super::Unix;
use crate::machine::{Machine, MachineSaid, kept_os_name, offset_of};

/// Where the system's own commands are: a command is looked for on these folders alone, never
/// on the person's `PATH`, so no program of theirs answers for the system.
const SYSTEM_PATH: &str = "/usr/sbin:/usr/bin:/sbin:/bin";

/// How much of a system file or a command's output is read: each is a few lines; `/proc/stat`
/// lists its processors first, so this holds a thousand of them.
const READ_BYTES: usize = 64 * 1024;

const LINUX: bool = cfg!(target_os = "linux");
const MAC: bool = cfg!(target_os = "macos");

impl Machine for Unix {
    fn system() -> MachineSaid {
        if LINUX {
            let line = |path| file(path).map(|text| text.trim().to_owned());
            return MachineSaid {
                kernel: line("/proc/sys/kernel/osrelease"),
                hostname: line("/proc/sys/kernel/hostname"),
                cpus: file("/proc/stat")
                    .map(|stat| said::online_cpus(&stat))
                    .filter(|cpus| *cpus > 0),
                memory: file("/proc/meminfo").and_then(|text| said::mem_total(&text)),
            };
        }
        let mut argv = vec!["sysctl", "-n"];
        argv.extend(said::sysctl_keys(MAC));
        run(&argv).map_or_else(MachineSaid::default, |out| said::sysctl(&out))
    }

    fn own_name() -> Option<String> {
        if MAC {
            return run(&["scutil", "--get", "ComputerName"]);
        }
        let text = file("/etc/machine-info").filter(|_| LINUX)?;
        said::pretty_hostname(&text).map(str::to_owned)
    }

    fn os_name() -> Option<String> {
        if MAC {
            let plist = file("/System/Library/CoreServices/SystemVersion.plist")?;
            return kept_os_name(&said::mac_os_name(&plist));
        }
        let release = file("/etc/os-release").filter(|_| LINUX)?;
        kept_os_name(said::pretty_name(&release)?)
    }

    fn utc_offset_minutes() -> Option<i32> {
        offset_of(&run(&["date", "+%z"])?)
    }
}

/// A system file's start; none when it cannot be read.
fn file(path: &str) -> Option<String> {
    let mut text = String::new();
    File::open(path)
        .ok()?
        .take(u64::try_from(READ_BYTES).unwrap_or(u64::MAX))
        .read_to_string(&mut text)
        .ok()?;
    Some(text)
}

/// What one of the system's commands printed, when it ended well.
fn run(argv: &[&str]) -> Option<String> {
    let (program, rest) = argv.split_first()?;
    let out = Command::new(program)
        .args(rest)
        .env_clear()
        .env("PATH", SYSTEM_PATH)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    let head = out.stdout.get(..out.stdout.len().min(READ_BYTES))?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(head).into_owned())
}
