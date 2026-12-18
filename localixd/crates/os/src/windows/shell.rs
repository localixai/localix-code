//! [`Shell`] on Windows: the person's shell is PowerShell 7 (`pwsh.exe`) when it is on their
//! `PATH`, else Windows PowerShell, else `cmd.exe`, both in the system's folder; a `SHELL` that
//! names a program that is there (as Git's bash sets it) is taken first. PowerShell is made to say
//! its marks (OSC 133 and OSC 7) by a file of the daemon's own it reads after the person's profile
//! (`marks/profile.ps1`); `cmd.exe` starts as it is, and runs a command line (`/D /S /C`). Windows
//! has no login shell: a program the system starts already has the person's `PATH`. The console's
//! width is the console's own.

use std::collections::BTreeMap;
use std::io::IsTerminal as _;
use std::os::windows::io::AsRawHandle as _;
use std::path::{Path, PathBuf};

use windows_sys::Win32::System::Console::{CONSOLE_SCREEN_BUFFER_INFO, GetConsoleScreenBufferInfo};

use super::Windows;
use crate::shell::{Marked, Shell};

/// What PowerShell reads after the person's profile.
const PROFILE: &str = include_str!("marks/profile.ps1");

/// The folders the system's own programs are in, under `SYSTEMROOT`.
const SYSTEM_PATH: [&str; 2] = [r"C:\Windows\System32", r"C:\Windows"];

/// The system's folder: `SYSTEMROOT`, else where Windows is put.
fn system_root(env: &BTreeMap<String, String>) -> PathBuf {
    env.get("SYSTEMROOT")
        .filter(|root| Path::new(root).is_absolute())
        .map_or_else(|| PathBuf::from(r"C:\Windows"), PathBuf::from)
}

/// `name` in a folder of `env`'s `PATH`, when it is a file there.
fn on_path(env: &BTreeMap<String, String>, name: &str) -> Option<PathBuf> {
    let path = env.get("PATH")?;
    std::env::split_paths(path)
        .filter(|folder| folder.is_absolute())
        .map(|folder| folder.join(name))
        .find(|candidate| candidate.is_file())
}

/// Whether `program` is PowerShell, of either kind.
fn powershell(program: &str) -> bool {
    Path::new(program)
        .file_stem()
        .and_then(|stem| stem.to_str())
        .is_some_and(|stem| {
            stem.eq_ignore_ascii_case("pwsh") || stem.eq_ignore_ascii_case("powershell")
        })
}

impl Shell for Windows {
    fn name_default(_env: &mut BTreeMap<String, String>) {
        // No variable names the shell on Windows: the one run is found each time (`program`).
    }

    fn program(env: &BTreeMap<String, String>) -> String {
        let named = env
            .get("SHELL")
            .map(PathBuf::from)
            .filter(|shell| shell.is_absolute() && shell.is_file());
        let root = system_root(env);
        let found = named
            .or_else(|| on_path(env, "pwsh.exe"))
            .or_else(|| {
                Some(root.join(r"System32\WindowsPowerShell\v1.0\powershell.exe"))
                    .filter(|shell| shell.is_file())
            })
            .unwrap_or_else(|| root.join(r"System32\cmd.exe"));
        found.to_string_lossy().into_owned()
    }

    fn login(program: &str) -> Vec<String> {
        if powershell(program) {
            vec![program.to_owned(), "-NoLogo".to_owned()]
        } else {
            vec![program.to_owned()]
        }
    }

    fn command(env: &BTreeMap<String, String>) -> Vec<String> {
        // The command interpreter's own form: `/S /C` takes the rest of the line as it is.
        let cmd = system_root(env).join(r"System32\cmd.exe");
        vec![
            cmd.to_string_lossy().into_owned(),
            "/D".to_owned(),
            "/S".to_owned(),
            "/C".to_owned(),
        ]
    }

    fn locale() -> Option<&'static str> {
        None
    }

    fn marks(program: &str, folder: &Path) -> Option<Marked> {
        if !powershell(program) {
            return None;
        }
        let file = folder.join("powershell").join("profile.ps1");
        // The person's profile is read as it always is; this file after it, by its literal path.
        let quoted = file.to_string_lossy().replace('\'', "''");
        let argv = vec![
            program.to_owned(),
            "-NoLogo".to_owned(),
            "-NoExit".to_owned(),
            "-Command".to_owned(),
            format!(". '{quoted}'"),
        ];
        Some(Marked {
            file,
            contents: PROFILE,
            argv: Some(argv),
            env: Vec::new(),
            kept: Vec::new(),
        })
    }

    fn login_env(_program: &str) -> Option<&'static [&'static str]> {
        None
    }

    fn login_env_plain() -> Option<&'static [&'static str]> {
        None
    }

    fn system_path() -> &'static [&'static str] {
        &SYSTEM_PATH
    }

    fn console_columns(error: bool) -> Option<u16> {
        let (console, handle) = if error {
            let stderr = std::io::stderr();
            (stderr.is_terminal(), stderr.as_raw_handle())
        } else {
            let stdout = std::io::stdout();
            (stdout.is_terminal(), stdout.as_raw_handle())
        };
        if !console {
            return None;
        }
        let mut info = CONSOLE_SCREEN_BUFFER_INFO::default();
        // SAFETY: the standard stream's handle lives as long as the process; `info` is written
        // whole on success.
        let said = unsafe { GetConsoleScreenBufferInfo(handle, &raw mut info) };
        if said == 0 {
            return None;
        }
        let window = info.srWindow;
        let columns = i32::from(window.Right) - i32::from(window.Left) + 1;
        u16::try_from(columns).ok().filter(|columns| *columns > 0)
    }
}
