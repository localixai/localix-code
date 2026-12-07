//! What Unix's own files and commands say of the machine, read as text the port was handed: no
//! read here, so each is tested on given text.

use crate::machine::MachineSaid;

/// macOS `SystemVersion.plist`'s `ProductName` and `ProductVersion`, joined by a space.
pub(super) fn mac_os_name(plist: &str) -> String {
    ["ProductName", "ProductVersion"]
        .iter()
        .filter_map(|key| plist_string(plist, key))
        .filter(|value| !value.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

/// A plist's `<key>KEY</key>`, then white space, then `<string>VALUE</string>`: the first such
/// value (the pattern `/<key>KEY<\/key>\s*<string>([^<]*)<\/string>/`).
fn plist_string<'t>(text: &'t str, key: &str) -> Option<&'t str> {
    let marker = format!("<key>{key}</key>");
    text.match_indices(&marker).find_map(|(at, _)| {
        let rest = text.get(at.checked_add(marker.len())?..)?;
        let rest = rest.trim_start_matches(char::is_whitespace);
        let value = rest.strip_prefix("<string>")?;
        let end = value.find('<')?;
        value
            .get(end..)?
            .starts_with("</string>")
            .then(|| value.get(..end))?
    })
}

/// `/etc/os-release`'s `PRETTY_NAME`, its quotes off: the first line that is
/// `PRETTY_NAME=`, an optional `"`, no `"`, an optional `"` (the pattern
/// `/^PRETTY_NAME="?([^"\n]*)"?$/m`; a line's `\r` ends it, as `$` does there).
pub(super) fn pretty_name(text: &str) -> Option<&str> {
    text.lines().find_map(|line| {
        let rest = line.strip_prefix("PRETTY_NAME=")?;
        let rest = rest.strip_prefix('"').unwrap_or(rest);
        let end = rest.find('"').unwrap_or(rest.len());
        let after = rest.get(end..)?;
        matches!(after, "" | "\"").then(|| rest.get(..end))?
    })
}

/// `/etc/machine-info`'s `PRETTY_HOSTNAME`, what `hostnamectl --pretty` prints: double-quoted,
/// single-quoted or bare.
pub(super) fn pretty_hostname(text: &str) -> Option<&str> {
    text.lines().find_map(|line| {
        let rest = line.strip_prefix("PRETTY_HOSTNAME=")?;
        Some(
            unquoted(rest, '"')
                .or_else(|| unquoted(rest, '\''))
                .unwrap_or(rest),
        )
    })
}

/// `rest` inside one pair of `quote`s with no other `quote` in it.
fn unquoted(rest: &str, quote: char) -> Option<&str> {
    let inner = rest.strip_prefix(quote)?.strip_suffix(quote)?;
    (!inner.contains(quote)).then_some(inner)
}

/// How many processors are online, from `/proc/stat`: a `cpuN` line each (what Node's
/// `os.cpus()` lists on Linux).
pub(super) fn online_cpus(proc_stat: &str) -> u64 {
    let lines = proc_stat.lines().filter(|line| {
        line.strip_prefix("cpu")
            .is_some_and(|rest| rest.starts_with(|c: char| c.is_ascii_digit()))
    });
    u64::try_from(lines.count()).unwrap_or(u64::MAX)
}

/// The memory, in bytes, from `/proc/meminfo`'s `MemTotal:` in kB (Node's `os.totalmem()`).
pub(super) fn mem_total(meminfo: &str) -> Option<u64> {
    let line = meminfo
        .lines()
        .find_map(|line| line.strip_prefix("MemTotal:"))?;
    let kib: u64 = line.trim().trim_end_matches("kB").trim().parse().ok()?;
    kib.checked_mul(1024)
}

/// The keys asked of `sysctl -n`, in the order [`sysctl`] reads them: the memory is
/// `hw.memsize` on macOS, `hw.physmem` on the BSDs.
pub(super) const fn sysctl_keys(mac: bool) -> [&'static str; 4] {
    let memory = if mac { "hw.memsize" } else { "hw.physmem" };
    ["kern.osrelease", "kern.hostname", "hw.ncpu", memory]
}

/// `sysctl -n`'s answer for [`sysctl_keys`], read a line a key.
pub(super) fn sysctl(out: &str) -> MachineSaid {
    let mut lines = out.lines().map(str::trim);
    let mut text = || {
        lines
            .next()
            .filter(|line| !line.is_empty())
            .map(str::to_owned)
    };
    let (kernel, hostname, cpus, memory) = (text(), text(), text(), text());
    MachineSaid {
        kernel,
        hostname,
        cpus: cpus.and_then(|cpus| cpus.parse().ok()),
        memory: memory.and_then(|memory| memory.parse().ok()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::machine::kept_os_name;

    const PLIST: &str = "<dict>\n\t<key>ProductBuildVersion</key>\n\t<string>25G5</string>\n\t\
        <key>ProductName</key>\n\t<string>macOS</string>\n\t<key>ProductVersion</key>\n\t\
        <string>26.1</string>\n</dict>";

    #[test]
    fn a_system_says_its_name_and_version_in_its_own_file() {
        assert_eq!(mac_os_name(PLIST), "macOS 26.1");
        let release = "NAME=\"Ubuntu\"\nPRETTY_NAME=\"Ubuntu 24.04.1 LTS\"\nID=ubuntu\n";
        assert_eq!(pretty_name(release), Some("Ubuntu 24.04.1 LTS"));
        assert_eq!(pretty_name("PRETTY_NAME=Arch\n"), Some("Arch"));
        assert_eq!(pretty_name("PRETTY_NAME=\"a\"b\"\n"), None);
        assert_eq!(pretty_name("ID=x\n"), None);
        assert_eq!(mac_os_name("<key>ProductName</key><string></string>"), "");
        let long = format!("  {}", "é".repeat(200));
        let kept = kept_os_name(&long).unwrap_or_default();
        assert_eq!(kept.chars().count(), 120);
        assert_eq!(kept_os_name("  "), None);
    }

    #[test]
    fn a_pretty_hostname_is_read_quoted_or_bare() {
        let file = "PRETTY_HOSTNAME=\"Build box\"\nCHASSIS=server\n";
        assert_eq!(pretty_hostname(file), Some("Build box"));
        assert_eq!(
            pretty_hostname("PRETTY_HOSTNAME='Lab  one'"),
            Some("Lab  one")
        );
        assert_eq!(pretty_hostname("PRETTY_HOSTNAME=plain"), Some("plain"));
        assert_eq!(pretty_hostname("CHASSIS=server\n"), None);
    }

    #[test]
    fn linux_says_its_processors_and_memory_in_proc() {
        let stat = "cpu  10 0 5\ncpu0 1 0 2\ncpu1 3 0 1\ncpufreq x\nintr 5\n";
        assert_eq!(online_cpus(stat), 2);
        let meminfo = "MemFree:  12 kB\nMemTotal:       16314208 kB\n";
        assert_eq!(mem_total(meminfo), Some(16_314_208 * 1024));
        assert_eq!(mem_total("MemFree: 1 kB\n"), None);
    }

    #[test]
    fn sysctl_answers_a_line_a_key() {
        let read = sysctl("25.1.0\nstudio.local\n12\n34359738368\n");
        assert_eq!(read.kernel.as_deref(), Some("25.1.0"));
        assert_eq!(read.hostname.as_deref(), Some("studio.local"));
        assert_eq!((read.cpus, read.memory), (Some(12), Some(34_359_738_368)));
        assert_eq!(sysctl(""), MachineSaid::default());
        assert_eq!(sysctl_keys(true)[3], "hw.memsize");
        assert_eq!(sysctl_keys(false)[3], "hw.physmem");
    }
}
