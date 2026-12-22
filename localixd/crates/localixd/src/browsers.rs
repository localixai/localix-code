//! Localix Code for Chrome starts `localixd` itself, so a person who installed it types nothing
//! more: a Chromium browser runs a native messaging host it finds by a file named for the host in
//! `NativeMessagingHosts` under its own folder, and only for the extensions that file lists
//! (`allowed_origins`). `localixd browsers` writes that file for each browser here (`install.sh`
//! runs it); the browser then starts `localixd chrome-extension://<id>/`, which carries its
//! messages to the `serve` of this machine, starting one when none runs, as `localixd acp` does.
//! The connection is the device `browser`, asked for on the Unix socket (`?device=browser`): a
//! narrower `local` whose grant keeps it to its chats' folder (`~/.localix/chrome`, made here),
//! where the extension makes a folder for each new chat. What a page shows the agent is written
//! by whoever made the page, so the agent it talks to never reaches the rest of the machine.
//!
//! The first message toward the extension says where the person's home and the chats' folder
//! are and which `localixd` answers (`hello`); every message after it is a piece of an ACP line
//! (`localixd_transport::native`).

use std::collections::BTreeMap;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use localixd_os::{BrowserFolder, Native, Places as _};
use localixd_transport::{CLIENT_MESSAGE_BYTES, Lines, native, native_frame};
use serde::Serialize;
use tokio::io::AsyncWriteExt as _;

/// The host's name, as the extension asks for it (`chrome.runtime.connectNative`).
pub const HOST: &str = "ai.localix.localixd";

/// The extensions that may start the host: Localix Code for Chrome, by the id its key gives it.
const EXTENSIONS: [&str; 1] = ["nnpccconldndckkkfgjhnininfjmapfp"];

/// Where the host reaches `serve` on its socket: as this machine's browser, not as `local`.
pub const BROWSER_URL: &str = "ws://localhost/acp?device=browser";

/// The browser's chats' folder under the person's home (`access::BROWSER_CHATS`), made when
/// missing, by its real path: the folder the grant of `browser` names.
///
/// # Errors
/// When no home is set, or the folder cannot be made.
pub fn chats_folder(home: &Path, env: &BTreeMap<String, String>) -> std::io::Result<String> {
    let access = crate::access::AccessFile::read(home, env).map_err(std::io::Error::other)?;
    let chats = access.browser_chats();
    std::fs::create_dir_all(&chats)?;
    let real = std::fs::canonicalize(&chats)?;
    Ok(real.to_string_lossy().into_owned())
}

/// How a browser starts the host: the first argument is the extension's origin, as
/// `chrome-extension://<id>/`.
pub const ORIGIN_PREFIX: &str = "chrome-extension://";

/// The file a browser reads to find the host.
#[derive(Serialize)]
struct Manifest<'a> {
    name: &'a str,
    description: &'a str,
    path: &'a str,
    #[serde(rename = "type")]
    kind: &'a str,
    allowed_origins: Vec<String>,
}

/// The host file's text for the program at `program`.
#[must_use]
pub fn manifest(program: &Path) -> String {
    let manifest = Manifest {
        name: HOST,
        description: "localixd, for Localix Code for Chrome",
        path: &program.to_string_lossy(),
        kind: "stdio",
        allowed_origins: (EXTENSIONS.iter())
            .map(|id| format!("{ORIGIN_PREFIX}{id}/"))
            .collect(),
    };
    let mut text = serde_json::to_string_pretty(&manifest).unwrap_or_default();
    text.push('\n');
    text
}

/// Where a browser's host file goes, in its own folder.
fn host_file(browser: &BrowserFolder) -> PathBuf {
    browser
        .folder
        .join("NativeMessagingHosts")
        .join(format!("{HOST}.json"))
}

/// The program a browser should start: the link `install.sh` keeps at `~/.local/bin/localixd`,
/// which follows every update, when it is this program; else this program's own path.
fn program(env: &BTreeMap<String, String>) -> Option<PathBuf> {
    let this = std::env::current_exe().ok()?;
    let link = Native::home(env).map(|home| Path::new(home).join(".local/bin/localixd"));
    let same = |link: &Path| {
        matches!(
            (std::fs::canonicalize(link), std::fs::canonicalize(&this)),
            (Ok(a), Ok(b)) if a == b
        )
    };
    Some(link.filter(|link| same(link)).unwrap_or(this))
}

fn say(text: &str) {
    drop(writeln!(std::io::stdout(), "{text}"));
}

fn complain(text: &str) {
    drop(writeln!(std::io::stderr(), "localixd: {text}"));
}

/// What happened in one browser.
enum Outcome {
    Written,
    Kept,
    Removed,
    Failed(String),
}

/// Writes `text` to `file` whole and atomically unless it holds it already. The person's folders
/// may be links of theirs: the file's folder is taken by its real path first.
fn put(file: &Path, text: &str) -> Outcome {
    let folder = file.parent().unwrap_or(file);
    let folder = match localixd_fs::tree::real_or_nearest(folder) {
        Ok(folder) => folder,
        Err(error) => return Outcome::Failed(error.to_string()),
    };
    let file = &folder.join(file.file_name().unwrap_or_default());
    let now = match localixd_fs::tree::read(file, 1 << 16, 0) {
        Ok(content) if content.bytes == text.as_bytes() => return Outcome::Kept,
        Ok(content) => Some(content.hash),
        Err(localixd_fs::Error::Missing { .. }) => None,
        Err(error) => return Outcome::Failed(error.to_string()),
    };
    match localixd_fs::write::replace(file, text.as_bytes(), now.as_deref()) {
        Ok(_) => Outcome::Written,
        Err(error) => Outcome::Failed(error.to_string()),
    }
}

fn take_away(file: &Path) -> Option<Outcome> {
    match std::fs::remove_file(file) {
        Ok(()) => Some(Outcome::Removed),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Err(error) => Some(Outcome::Failed(error.to_string())),
    }
}

/// `localixd browsers [--remove]`: writes the host file in each browser installed here, or takes
/// it away; says which, and exits 1 only when one could not be written.
pub fn run(remove: bool) -> ExitCode {
    let env = Native::environment();
    let Some(home) = Native::home(&env) else {
        complain("no home is set, so no browser's folder can be found");
        return ExitCode::from(1);
    };
    let Some(program) = program(&env) else {
        complain("this program's own path cannot be read");
        return ExitCode::from(1);
    };
    let text = manifest(&program);
    let installed: Vec<BrowserFolder> = Native::browser_folders(Path::new(home))
        .into_iter()
        .filter(|browser| browser.folder.is_dir())
        .collect();
    let mut failed = false;
    for browser in &installed {
        let file = host_file(browser);
        let outcome = if remove {
            take_away(&file)
        } else {
            Some(put(&file, &text))
        };
        let said = match outcome {
            None => continue,
            Some(Outcome::Written | Outcome::Kept) => "Localix Code for Chrome can start localixd",
            Some(Outcome::Removed) => "Localix Code for Chrome no longer starts localixd",
            Some(Outcome::Failed(why)) => {
                failed = true;
                complain(&format!(
                    "{}: {} could not be written: {why}",
                    browser.name,
                    file.display()
                ));
                continue;
            }
        };
        say(&format!("{}: {said}", browser.name));
    }
    if installed.is_empty() {
        say("No Chromium browser is installed for this user: nothing to do");
    }
    if failed {
        ExitCode::from(1)
    } else {
        ExitCode::SUCCESS
    }
}

/// The first message toward the extension.
#[derive(Serialize)]
struct Hello<'a> {
    hello: HelloBody<'a>,
}

#[derive(Serialize)]
struct HelloBody<'a> {
    home: &'a str,
    /// The folder the browser's chats are made in, one folder each.
    chats: &'a str,
    version: &'a str,
}

/// The host's side once `serve` is reached: says hello on stdout, then carries the browser's
/// pieces to `daemon` and back as `localixd acp` carries lines.
///
/// # Errors
/// When stdout or the daemon's connection fails.
pub async fn host(
    daemon: Lines,
    env: &BTreeMap<String, String>,
    chats: &str,
) -> std::io::Result<()> {
    let hello = Hello {
        hello: HelloBody {
            home: Native::home(env).unwrap_or_default(),
            chats,
            version: env!("CARGO_PKG_VERSION"),
        },
    };
    let json = serde_json::to_vec(&hello).map_err(std::io::Error::other)?;
    let mut stdout = tokio::io::stdout();
    stdout.write_all(&native_frame(&json)).await?;
    stdout.flush().await?;
    let opened = crate::bridge::opening::Opened::default();
    crate::bridge::carry(native(CLIENT_MESSAGE_BYTES), daemon, opened).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_host_file_names_the_program_and_lets_in_the_extension_alone() {
        let text = manifest(Path::new("/home/person/.local/bin/localixd"));
        let read: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert_eq!(read["name"], HOST);
        assert_eq!(read["type"], "stdio");
        assert_eq!(read["path"], "/home/person/.local/bin/localixd");
        assert_eq!(
            read["allowed_origins"],
            serde_json::json!(["chrome-extension://nnpccconldndckkkfgjhnininfjmapfp/"])
        );
    }

    #[test]
    fn a_hosts_name_is_one_a_browser_takes() {
        // Lowercase letters, digits, underscores and dots, never at either end.
        assert!(HOST.bytes().all(|byte| byte.is_ascii_lowercase()
            || byte.is_ascii_digit()
            || matches!(byte, b'_' | b'.')));
        assert!(!HOST.starts_with('.') && !HOST.ends_with('.'));
    }

    #[test]
    fn a_file_is_written_once_and_kept_while_it_says_the_same() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("NativeMessagingHosts").join("host.json");
        assert!(matches!(put(&file, "a\n"), Outcome::Written));
        assert!(matches!(put(&file, "a\n"), Outcome::Kept));
        assert!(matches!(put(&file, "b\n"), Outcome::Written));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "b\n");
        assert!(matches!(take_away(&file), Some(Outcome::Removed)));
        assert!(take_away(&file).is_none());
    }
}
