//! The command that runs a program inside a server's Ubuntu: proot, shipped in the APK as a native
//! library (`libproot.so`, with its loader and the libraries it links), run from the app's native
//! library folder, the one place Android 10 and later let an app start a program from. proot
//! makes the system's folder the root, binds the phone's `/dev`, `/proc` and `/sys`, fakes root
//! (`-0`), turns the hard links programs make into symbolic ones (Android refuses hard links in
//! an app's storage), and starts the program with a clean environment of its own.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

/// Where the pieces are on the phone.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Layout {
    /// The app's native library folder (`nativeLibraryDir`), which holds proot.
    pub native: PathBuf,
    /// The server's Ubuntu, its root.
    pub root: PathBuf,
    /// The system's shared memory (`/dev/shm`): a folder of the app's own beside the root, never
    /// one inside it, whose name the system's programs could make a link the phone follows.
    pub shm: PathBuf,
    /// A folder for proot's own files.
    pub tmp: PathBuf,
    /// Stand-ins for `/proc` files the phone keeps from the app: each host file and its name.
    pub fake_proc: Vec<(PathBuf, String)>,
    /// Folders of the app shared into the system: each host folder and its path there.
    pub shared: Vec<(PathBuf, String)>,
}

/// A program to start: its path, arguments and environment, nothing inherited.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Command {
    /// proot's path.
    pub program: PathBuf,
    /// Its arguments, the guest program's at the end.
    pub args: Vec<OsString>,
    /// proot's own environment.
    pub env: Vec<(String, OsString)>,
}

/// The PATH inside the system.
pub const PATH: &str = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

/// The environment every program in a server starts with, before what a caller adds.
pub fn guest_env() -> Vec<(String, String)> {
    [
        ("HOME", "/root"),
        ("USER", "root"),
        ("LOGNAME", "root"),
        ("SHELL", "/bin/bash"),
        ("PATH", PATH),
        ("LANG", "C.UTF-8"),
        ("TERM", "xterm-256color"),
        ("TMPDIR", "/tmp"),
        ("BROWSER", "/usr/local/bin/xdg-open"),
        ("SSL_CERT_FILE", "/etc/ssl/certs/ca-certificates.crt"),
        ("npm_config_update_notifier", "false"),
        ("npm_config_fund", "false"),
        ("npm_config_audit", "false"),
    ]
    .into_iter()
    .map(|(name, value)| (name.to_owned(), value.to_owned()))
    .collect()
}

fn bind(args: &mut Vec<OsString>, from: impl AsRef<Path>, to: Option<&str>) {
    let mut spec = from.as_ref().as_os_str().to_owned();
    if let Some(to) = to {
        spec.push(":");
        spec.push(to);
    }
    args.push("-b".into());
    args.push(spec);
}

/// The command that runs `argv` in the system with `env` (a name given twice takes the later).
pub fn command(layout: &Layout, env: &[(String, String)], argv: &[&str]) -> Command {
    let mut args: Vec<OsString> = ["--kill-on-exit", "--link2symlink", "--sysvipc", "-0"]
        .into_iter()
        .map(OsString::from)
        .collect();
    args.push("-r".into());
    args.push(layout.root.clone().into_os_string());
    for shared in ["/dev", "/proc", "/sys"] {
        bind(&mut args, shared, None);
    }
    bind(&mut args, "/dev/urandom", Some("/dev/random"));
    bind(&mut args, "/proc/self/fd", Some("/dev/fd"));
    bind(&mut args, &layout.shm, Some("/dev/shm"));
    for (host, name) in &layout.fake_proc {
        bind(&mut args, host, Some(&format!("/proc/{name}")));
    }
    for (host, guest) in &layout.shared {
        bind(&mut args, host, Some(guest));
    }
    args.extend(["-w", "/root", "/usr/bin/env", "-i"].map(OsString::from));
    let mut merged: Vec<(String, String)> = Vec::new();
    for (name, value) in env {
        merged.retain(|(kept, _)| kept != name);
        merged.push((name.clone(), value.clone()));
    }
    args.extend(
        merged
            .iter()
            .map(|(n, v)| OsString::from(format!("{n}={v}"))),
    );
    args.extend(argv.iter().map(OsString::from));
    Command {
        program: layout.native.join("libproot.so"),
        args,
        env: vec![
            (
                "PROOT_LOADER".to_owned(),
                layout.native.join("libproot-loader.so").into(),
            ),
            ("PROOT_TMP_DIR".to_owned(), layout.tmp.clone().into()),
            ("LD_LIBRARY_PATH".to_owned(), layout.native.clone().into()),
        ],
    }
}

/// A shell line run by bash as a login shell would, so the system's profile is read.
pub fn shell(line: &str) -> [&str; 3] {
    ["/bin/bash", "-lc", line]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn layout() -> Layout {
        Layout {
            native: PathBuf::from("/data/app/x/lib/arm64"),
            root: PathBuf::from("/data/user/0/ai.localix.code/files/s/ab12cd/r"),
            shm: PathBuf::from("/data/user/0/ai.localix.code/files/s/ab12cd/shm"),
            tmp: PathBuf::from("/data/user/0/ai.localix.code/cache/proot"),
            fake_proc: vec![(PathBuf::from("/f/stat"), "stat".to_owned())],
            shared: vec![(PathBuf::from("/f/n"), "/root/.npm/_cacache".to_owned())],
        }
    }

    fn strings(command: &Command) -> Vec<String> {
        command
            .args
            .iter()
            .map(|a| a.to_string_lossy().into_owned())
            .collect()
    }

    #[test]
    fn proot_runs_from_the_native_folder_with_its_loader() {
        let command = command(&layout(), &[], &["/bin/true"]);
        assert_eq!(
            command.program,
            PathBuf::from("/data/app/x/lib/arm64/libproot.so")
        );
        let names: Vec<&str> = command.env.iter().map(|(n, _)| n.as_str()).collect();
        assert_eq!(names, ["PROOT_LOADER", "PROOT_TMP_DIR", "LD_LIBRARY_PATH"]);
        assert_eq!(
            command.env[0].1,
            OsString::from("/data/app/x/lib/arm64/libproot-loader.so")
        );
    }

    #[test]
    fn the_system_is_the_root_with_the_phones_devices_and_the_stand_ins() {
        let args = strings(&command(&layout(), &[], &["/bin/true"]));
        let at = |flag: &str| args.iter().position(|a| a == flag);
        assert_eq!(
            at("-r").and_then(|i| args.get(i + 1)).map(String::as_str),
            Some("/data/user/0/ai.localix.code/files/s/ab12cd/r")
        );
        assert!(args.contains(&"/f/stat:/proc/stat".to_owned()));
        assert!(args.contains(&"/f/n:/root/.npm/_cacache".to_owned()));
        assert!(
            args.contains(&"/data/user/0/ai.localix.code/files/s/ab12cd/shm:/dev/shm".to_owned()),
            "{args:?}"
        );
        let root = format!("{}/", layout().root.display());
        let binds = args.iter().zip(args.iter().skip(1));
        for (_, spec) in binds.filter(|(flag, _)| *flag == "-b") {
            assert!(!spec.starts_with(&root), "{spec}: the server can change it");
        }
        assert!(args.contains(&"--link2symlink".to_owned()));
        assert_eq!(args.last().map(String::as_str), Some("/bin/true"));
    }

    #[test]
    fn the_guest_starts_clean_and_a_later_variable_wins() {
        let mut env = guest_env();
        env.push(("PATH".to_owned(), "/x".to_owned()));
        let args = strings(&command(&layout(), &env, &["a", "b"]));
        let i = args.iter().position(|a| a == "-i").unwrap_or(0);
        assert_eq!(args.get(i - 1).map(String::as_str), Some("/usr/bin/env"));
        let paths: Vec<&String> = args.iter().filter(|a| a.starts_with("PATH=")).collect();
        assert_eq!(paths, [&"PATH=/x".to_owned()]);
        assert!(args.ends_with(&["a".to_owned(), "b".to_owned()]));
    }

    #[test]
    fn a_shell_line_is_one_argument() {
        assert_eq!(
            shell("echo a; echo b"),
            ["/bin/bash", "-lc", "echo a; echo b"]
        );
    }
}
