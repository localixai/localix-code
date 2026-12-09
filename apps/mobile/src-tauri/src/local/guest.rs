//! The files the app writes into a server's Ubuntu so it works on a phone, and what it reads back
//! from the programs it runs there. Pure text in, text out; the runner writes and runs.
//!
//! - `/etc/resolv.conf` and `/etc/hosts`: Android has neither; the phone's resolvers go first.
//! - `/etc/ssl/certs/ca-certificates.crt`: the phone's own trusted roots, so localixd's TLS (the
//!   system's store) and every other program trusts what the phone trusts, with no download.
//! - The browser opener (`xdg-open` and the names programs look for): it hands an address to the
//!   app through a folder the app watches, and the app opens it in the phone's browser.
//! - Stand-ins for the few `/proc` files Android does not let an app read.

use std::net::IpAddr;

/// Where the opener leaves addresses, inside the system; the app watches it on the phone.
pub const OPEN_DIR: &str = "var/lib/localix-code/open";

/// The opener's path inside the system.
pub const OPENER: &str = "usr/local/bin/xdg-open";

/// The other names a program may look for a browser by, each a link to the opener.
pub const OPENER_NAMES: [&str; 4] = [
    "usr/local/bin/sensible-browser",
    "usr/local/bin/x-www-browser",
    "usr/local/bin/www-browser",
    "usr/local/bin/open",
];

/// Where the system's trusted roots are kept, as Ubuntu keeps them.
pub const CA_BUNDLE: &str = "etc/ssl/certs/ca-certificates.crt";

/// Resolvers used after the phone's own, when it gives fewer than three.
const FALLBACK_DNS: [&str; 2] = ["1.1.1.1", "8.8.8.8"];

/// `/etc/resolv.conf`: the phone's resolvers that read as addresses, then public ones, at most
/// three (as many as the resolver reads).
pub fn resolv_conf(phone: &[String]) -> String {
    let mut servers: Vec<IpAddr> = Vec::new();
    let given = phone.iter().map(String::as_str).chain(FALLBACK_DNS);
    for address in given {
        let Ok(ip) = address.trim().parse::<IpAddr>() else {
            continue;
        };
        if !servers.contains(&ip) && servers.len() < 3 {
            servers.push(ip);
        }
    }
    servers
        .iter()
        .map(|ip| format!("nameserver {ip}\n"))
        .collect()
}

/// `/etc/hosts`.
pub const HOSTS: &str = "127.0.0.1 localhost\n::1 localhost ip6-localhost ip6-loopback\n";

/// The opener: writes the address into a file of its own and renames it into the watched folder,
/// so the app reads a whole address once.
pub fn opener() -> String {
    format!(
        "#!/bin/sh\n\
         # Hands an address to Localix Code, which opens it in the phone's browser.\n\
         [ -n \"$1\" ] || exit 1\n\
         dir=/{OPEN_DIR}\n\
         mkdir -p \"$dir\"\n\
         file=\"$dir/.$$.$(date +%s%N)\"\n\
         printf '%s\\n' \"$1\" > \"$file\" && mv \"$file\" \"$dir/${{file##*/.}}\"\n"
    )
}

/// The address a file of the opener holds, when it is a web address; nothing else is opened.
pub fn opened(text: &str) -> Option<String> {
    let line = text.lines().next()?.trim();
    let web = line.starts_with("https://") || line.starts_with("http://");
    (web && line.len() <= 8192 && !line.chars().any(char::is_whitespace)).then(|| line.to_owned())
}

/// The trusted roots from the phone's certificate files: only their PEM blocks, one after another.
pub fn ca_bundle<'a>(files: impl IntoIterator<Item = &'a str>) -> String {
    const BEGIN: &str = "-----BEGIN CERTIFICATE-----";
    const END: &str = "-----END CERTIFICATE-----";
    let mut bundle = String::new();
    for text in files {
        let mut rest = text;
        while let Some(start) = rest.find(BEGIN) {
            let Some(len) = rest[start..].find(END) else {
                break;
            };
            let end = start + len + END.len();
            bundle.push_str(&rest[start..end]);
            bundle.push('\n');
            rest = &rest[end..];
        }
    }
    bundle
}

/// The token `localixd devices add <name> --token` printed: the line after it says it is shown.
pub fn token_of(said: &str) -> Option<String> {
    let mut lines = said.lines();
    lines.find(|line| line.contains("shown only now"))?;
    let token = lines.next()?.trim();
    (!token.is_empty() && !token.contains(char::is_whitespace)).then(|| token.to_owned())
}

/// A line of a program's output as a person reads it: its terminal codes (colours, the cursor's
/// moves) taken out, and what a carriage return wrote over dropped.
pub fn plain(line: &str) -> String {
    let last = line
        .rsplit('\r')
        .find(|part| !part.is_empty())
        .unwrap_or("");
    let mut out = String::with_capacity(last.len());
    let mut chars = last.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\u{1b}' {
            if !c.is_control() || c == '\t' {
                out.push(c);
            }
            continue;
        }
        match chars.next() {
            Some('[') => {
                while let Some(&next) = chars.peek() {
                    chars.next();
                    if ('@'..='~').contains(&next) {
                        break;
                    }
                }
            }
            Some(']') => {
                while let Some(next) = chars.next() {
                    if next == '\u{7}' || (next == '\u{1b}' && chars.next_if_eq(&'\\').is_some()) {
                        break;
                    }
                }
            }
            Some(_) | None => {}
        }
    }
    out
}

/// The page's origin, which the server lets connect to its port.
pub const ORIGIN: &str = "http://tauri.localhost";

/// `localixd serve`; where it listens is its `daemon.toml` ([`daemon_toml`]).
pub const SERVE: [&str; 2] = ["localixd", "serve"];

/// `~/.localixd/daemon.toml` of a server, written at each start: a loopback port that lets the
/// page in, beside the daemon's own socket. The server is the app's, so the file is too.
pub fn daemon_toml(port: u16) -> String {
    format!(
        "# Written by Localix Code at each start: the port the app connects to.\n\
         [listen]\n\
         socket = true\n\
         tcp = \"127.0.0.1:{port}\"\n\
         allowed_origins = [\"{ORIGIN}\"]\n"
    )
}

/// This app's device: a token, with the owner's profile, since the server is the person's own.
pub const ADD_DEVICE: &str = "localixd devices add 'Localix Code' --token --profile owner";

/// `harnesses.toml` as a new server starts with it: Claude Code's and Codex's adapters may see the
/// keys the person gives them in the app (each entry is passed over while its agent is absent).
pub const HARNESSES: &str = "\
# Written by Localix Code. The keys you give an agent in the app reach it through these.
[[harness]]
id = \"claude-acp\"
extends = \"claude-acp\"
passEnv = [\"ANTHROPIC_API_KEY\", \"CLAUDE_CODE_OAUTH_TOKEN\"]

[[harness]]
id = \"codex-acp\"
extends = \"codex-acp\"
passEnv = [\"OPENAI_API_KEY\", \"CODEX_API_KEY\"]
";

/// Codex's own settings on a phone: its Linux sandbox cannot start inside the app's system (it
/// needs kernel features the app's way of running Ubuntu does not give), so every command it ran
/// failed once ("No such file or directory") before running unsandboxed after a review. On a
/// phone the system itself is the boundary: Codex runs without a sandbox of its own there.
const CODEX_SANDBOX: &str = "\
# Written by Localix Code: Codex's Linux sandbox cannot start on a phone; this system is the boundary.
sandbox_mode = \"danger-full-access\"
";

/// What Codex's `config.toml` becomes on a phone, given what it holds now: the sandbox's line put
/// first (where a top-level key goes), or None when it already says how Codex is sandboxed.
pub fn codex_config(existing: Option<&str>) -> Option<String> {
    match existing {
        None => Some(CODEX_SANDBOX.to_owned()),
        Some(text)
            if text
                .lines()
                .any(|line| line.trim_start().starts_with("sandbox_mode")) =>
        {
            None
        }
        Some(text) => Some(format!("{CODEX_SANDBOX}\n{text}")),
    }
}

/// Where apt reads from: Ubuntu's archive for arm64, its `main` part alone, so the package lists
/// stay a few megabytes on a phone's data (`universe` is for the person to add).
pub const APT_SOURCES: &str = "\
Types: deb
URIs: http://ports.ubuntu.com/ubuntu-ports/
Suites: noble noble-updates noble-security
Components: main
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg
";

/// apt on a phone: no translations, no recommended packages, no prompts.
pub const APT_CONF: &str = "\
Acquire::Languages \"none\";
APT::Install-Recommends \"false\";
APT::Get::Assume-Yes \"true\";
";

/// The system's packages the agents need: libatomic for Node.js, git, curl and the certificates,
/// unzip for the agents localixd adds from the ACP registry as zip archives. One list for the
/// install and the update, so a package added later reaches the servers made before it.
macro_rules! tool_packages {
    () => {
        "libatomic1 ca-certificates git curl less unzip"
    };
}

/// What comes before apt: an install cut short (the app closed while packages unpacked) is
/// finished, keeping any changed config and asking nothing, since apt refuses every run until it
/// is; on a clean system it does nothing.
macro_rules! finish_cut_short {
    () => {
        "export DEBIAN_FRONTEND=noninteractive; dpkg --configure -a --force-confdef --force-confold && "
    };
}

/// The system's tools installed, when the system is prepared.
pub const TOOLS: &str = concat!(
    finish_cut_short!(),
    "apt-get update && apt-get install -y ",
    tool_packages!(),
    " && apt-get clean"
);

/// The system's packages brought to the newest of Ubuntu's archive, non-interactively, with every
/// tool of the list there (one added since the server was made is installed).
pub const UPGRADE: &str = concat!(
    finish_cut_short!(),
    "apt-get update && apt-get install -y ",
    tool_packages!(),
    " && apt-get upgrade -y -o Dpkg::Options::=--force-confold && apt-get clean"
);

/// The keys a person may give a server's agents, each with what a person reads.
pub const KEYS: [(&str, &str); 4] = [
    ("CLAUDE_CODE_OAUTH_TOKEN", "Claude Code token"),
    ("ANTHROPIC_API_KEY", "Anthropic API key"),
    ("OPENAI_API_KEY", "OpenAI API key"),
    ("CODEX_API_KEY", "Codex API key"),
];

/// A stand-in for a `/proc` file Android keeps from apps, by its name under `/proc`.
pub fn fake_proc(name: &str) -> Option<&'static str> {
    Some(match name {
        "loadavg" => "0.12 0.07 0.02 2/165 765\n",
        "stat" => {
            "cpu  1957 0 2877 93280 262 342 254 87 0 0\n\
             cpu0 31 0 226 12027 82 10 4 9 0 0\n\
             intr 0\nctxt 0\nbtime 0\nprocesses 0\nprocs_running 1\nprocs_blocked 0\n"
        }
        "uptime" => "124.08 932.80\n",
        "version" => "Linux version 6.12.0 (localix@localix) #1 SMP PREEMPT\n",
        "vmstat" => "nr_free_pages 136178\nnr_inactive_anon 1\nnr_active_anon 1\n",
        "sys/kernel/cap_last_cap" => "40\n",
        "sys/fs/inotify/max_user_watches" => "4096\n",
        _ => return None,
    })
}

/// The `/proc` files given a stand-in when the phone does not let the app read the real one.
pub const FAKE_PROC: [&str; 7] = [
    "loadavg",
    "stat",
    "uptime",
    "version",
    "vmstat",
    "sys/kernel/cap_last_cap",
    "sys/fs/inotify/max_user_watches",
];

#[cfg(test)]
#[path = "guest_tests.rs"]
mod tests;
