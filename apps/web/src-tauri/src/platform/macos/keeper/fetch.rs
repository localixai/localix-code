//! What the app fetches on this Mac, by the system's `curl` within a deadline: a short answer as
//! text (localixd's latest version, the app's update manifest), and a file (checksums, their
//! signature, an executable, the app's own update). Only over HTTPS, redirects included, unless
//! the asker allows plain HTTP (a dev build's Mac, whose files are still held to signed digests);
//! a `file://` address (a test's folder, a mirror on disk) is read as a file and nothing else.
//! The keeper of localixd and the app's updater (`../update`) both fetch through here.

use std::path::Path;
use std::process::Command;
use std::time::Duration;

use super::run::{token, within, within_into};

/// The longest a short answer is kept, in bytes: the latest version is one line.
const TEXT_MOST: usize = 64 * 1024;

/// How an address may be reached beyond HTTPS, and how much of it is taken.
#[derive(Debug, Clone, Copy, Default)]
pub(crate) struct Reach {
    /// Plain `http://` is read too: a dev build's own Mac.
    pub(crate) plain_http: bool,
    /// The most bytes taken, where the asker knows the size.
    pub(crate) most_bytes: Option<u64>,
}

/// `curl` for `url` into `file`, within `most`: quiet, failing on the host's refusal, following
/// redirects only to where the address itself may be read from. By its whole path, since the
/// app's own `PATH` is not the person's.
fn curl(url: &str, file: &Path, most: Duration, reach: Reach) -> Command {
    let protocol = if url.starts_with("file://") {
        "=file"
    } else if reach.plain_http && url.starts_with("http://") {
        "=http"
    } else {
        "=https"
    };
    let mut curl = Command::new("/usr/bin/curl");
    curl.args(["--fail", "--silent", "--show-error", "--location"])
        .args(["--proto", protocol, "--proto-redir", protocol])
        .args(["--retry", "2", "--connect-timeout", "20"])
        .args(["--max-time", &most.as_secs().max(1).to_string()])
        .args(["--user-agent", "localix-code"]);
    if let Some(bytes) = reach.most_bytes {
        curl.args(["--max-filesize", &bytes.to_string()]);
    }
    curl.arg("--output").arg(file).arg(url);
    curl
}

/// Why `url` was not fetched, in the words curl said it in.
fn not_fetched(url: &str, why: &str) -> String {
    let why = why
        .trim_start_matches("curl failed: ")
        .trim_start_matches("curl: ");
    format!("{url} was not fetched: {why}")
}

/// What `url` answers, as text of at most [`TEXT_MOST`] bytes, within `most`: fetched to a file
/// of this call's own in `dir`, read and removed.
pub(crate) fn text(url: &str, dir: &Path, most: Duration) -> Result<String, String> {
    text_reached(url, dir, most, Reach::default())
}

/// [`text`], reached as `reach` allows.
pub(crate) fn text_reached(
    url: &str,
    dir: &Path,
    most: Duration,
    reach: Reach,
) -> Result<String, String> {
    std::fs::create_dir_all(dir).map_err(|why| format!("{}: {why}", dir.display()))?;
    let body = dir.join(format!("answer-{}", token()));
    let reach = Reach {
        most_bytes: Some(TEXT_MOST as u64),
        ..reach
    };
    let fetch = curl(url, &body, most, reach);
    // Its own deadline is curl's; a little more is given for it to say so itself.
    let ran = within_into(
        fetch,
        std::process::Stdio::null(),
        most + Duration::from_secs(5),
        &|| {},
    );
    let read = std::fs::read(&body);
    let _ = std::fs::remove_file(&body);
    ran.map_err(|why| not_fetched(url, &why))?;
    let read = read.map_err(|why| not_fetched(url, &why.to_string()))?;
    // curl's --max-filesize alone does not hold it for an answer whose size is not told first.
    if read.len() > TEXT_MOST {
        let why = format!("the answer is larger than {TEXT_MOST} bytes");
        return Err(not_fetched(url, &why));
    }
    String::from_utf8(read).map_err(|why| format!("{url} answered what is no text ({why})"))
}

/// `url` written to `file`, within `most`. A fetch that fails leaves no file.
pub(crate) fn file(url: &str, file: &Path, most: Duration) -> Result<(), String> {
    file_told(url, file, most, Reach::default(), &|_| {})
}

/// [`file`], reached as `reach` allows; `told` hears how many bytes are there so far, as they
/// come and once at the end.
pub(crate) fn file_told(
    url: &str,
    file: &Path,
    most: Duration,
    reach: Reach,
    told: &dyn Fn(u64),
) -> Result<(), String> {
    let _ = std::fs::remove_file(file);
    let there = || std::fs::metadata(file).map_or(0, |file| file.len());
    let fetch = curl(url, file, most, reach);
    let ran = within(fetch, most + Duration::from_secs(5), &|| told(there()));
    if let Err(why) = ran {
        let _ = std::fs::remove_file(file);
        return Err(not_fetched(url, &why));
    }
    told(there());
    Ok(())
}

/// The arguments a fetch of `url` into `file` runs `curl` with, for a test to read.
#[cfg(test)]
fn asked(url: &str, file: &Path) -> Vec<String> {
    let curl = curl(url, file, Duration::from_secs(1), Reach::default());
    (curl.get_args())
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect()
}

#[cfg(test)]
#[path = "fetch_tests.rs"]
mod tests;
