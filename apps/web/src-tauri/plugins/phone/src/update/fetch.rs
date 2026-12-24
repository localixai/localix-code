//! The app's new APK, kept once in the app's files: fetched over HTTPS into a `.part` file (taken
//! up again where it stopped when the server allows a range), told byte by byte, never past its
//! published size, checked against its SHA-256 and only then given its name. A file kept under its
//! name is taken again only while its digest is the one pinned now: two pins may share a name (a
//! test channel's `app.apk`), and one kept for the older is removed and fetched anew.

use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use localix_code_update::Download;

/// The SHA-256 of a file, in lower-case hex.
pub fn sha256_of(path: &Path) -> io::Result<String> {
    let mut file = fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect())
}

/// Gives the finished `.part` its name when its digest is the pinned one; else removes it.
pub fn settle(part: &Path, download: &Download, into: &Path) -> io::Result<PathBuf> {
    let got = sha256_of(part)?;
    if got != download.sha256 {
        fs::remove_file(part)?;
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            format!("{} did not match its published checksum", download.file()),
        ));
    }
    let kept = into.join(download.file());
    fs::rename(part, &kept)?;
    Ok(kept)
}

/// The file of `download` kept in `cache`, when its digest is the pinned one; one that differs (kept
/// for an earlier pin of the same name) is removed.
pub fn kept(download: &Download, cache: &Path) -> io::Result<Option<PathBuf>> {
    let kept = cache.join(download.file());
    if !kept.exists() {
        return Ok(None);
    }
    if sha256_of(&kept)? == download.sha256 {
        return Ok(Some(kept));
    }
    fs::remove_file(&kept)?;
    Ok(None)
}

/// Fetches `download` into `cache` unless it is there, telling `seen` the bytes held and the
/// whole after each read; an error it gives ends the download, taken up again from there.
#[cfg(target_os = "android")]
pub fn fetch(
    download: &Download,
    cache: &Path,
    seen: &mut dyn FnMut(u64, u64) -> io::Result<()>,
) -> io::Result<PathBuf> {
    use std::io::Write;

    if let Some(kept) = kept(download, cache)? {
        seen(download.size, download.size)?;
        return Ok(kept);
    }
    fs::create_dir_all(cache)?;
    let part = cache.join(format!("{}.part", download.file()));
    let held = fs::metadata(&part).map_or(0, |meta| meta.len());
    if held >= download.size {
        return settle(&part, download, cache);
    }
    // A connection that never opens ends the step with why rather than holding it.
    let config = ureq::Agent::config_builder()
        .timeout_connect(Some(std::time::Duration::from_secs(30)))
        .build();
    let agent = ureq::Agent::new_with_config(config);
    let mut request = agent.get(&*download.url);
    if held > 0 {
        request = request.header("Range", &format!("bytes={held}-"));
    }
    let response = request.call().map_err(|error| {
        io::Error::other(format!("could not download {}: {error}", download.file()))
    })?;
    let resumed = response.status().as_u16() == 206;
    let mut file = fs::OpenOptions::new()
        .create(true)
        .write(true)
        .append(resumed)
        .truncate(!resumed)
        .open(&part)?;
    let mut have = if resumed { held } else { 0 };
    let whole = download.size.max(have);
    let mut body = response.into_body().into_reader();
    let mut buf = vec![0u8; 128 * 1024];
    loop {
        let n = body.read(&mut buf)?;
        if n == 0 {
            break;
        }
        have += n as u64;
        if have > download.size {
            drop(file);
            fs::remove_file(&part)?;
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                format!("{} is larger than published", download.file()),
            ));
        }
        file.write_all(&buf[..n])?;
        seen(have, whole)?;
    }
    file.sync_all()?;
    drop(file);
    settle(&part, download, cache)
}

/// A share in thousandths, so progress is told only when it moves visibly.
pub fn per_mille(done: u64, of: u64) -> u32 {
    if of == 0 {
        return 0;
    }
    let thousandths = u128::from(done.min(of)) * 1000 / u128::from(of);
    u32::try_from(thousandths).unwrap_or(1000)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::Scratch;

    const ABC: Download = Download {
        version: std::borrow::Cow::Borrowed("1"),
        url: std::borrow::Cow::Borrowed("https://example.com/abc"),
        sha256: std::borrow::Cow::Borrowed(
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
        ),
        size: 3,
    };

    #[test]
    fn a_file_is_named_only_when_its_digest_is_the_pinned_one() -> io::Result<()> {
        let scratch = Scratch::new("fetch")?;
        let part = scratch.path().join("abc.part");
        fs::write(&part, b"abc")?;
        let kept = settle(&part, &ABC, scratch.path())?;
        assert_eq!(kept, scratch.path().join("abc"));
        fs::write(&part, b"abd")?;
        let refused = settle(&part, &ABC, scratch.path());
        assert!(refused.is_err());
        assert!(!part.exists(), "a file that did not match is not kept");
        Ok(())
    }

    #[test]
    fn a_kept_file_is_taken_only_while_its_digest_is_the_pinned_one() -> io::Result<()> {
        let scratch = Scratch::new("fetch-kept")?;
        assert_eq!(kept(&ABC, scratch.path())?, None);
        fs::write(scratch.path().join("abc"), b"abc")?;
        assert_eq!(
            kept(&ABC, scratch.path())?,
            Some(scratch.path().join("abc"))
        );
        // The same name kept for an earlier pin: removed, to be fetched anew.
        fs::write(scratch.path().join("abc"), b"old")?;
        assert_eq!(kept(&ABC, scratch.path())?, None);
        assert!(!scratch.path().join("abc").exists());
        Ok(())
    }

    #[test]
    fn per_mille_is_bounded_and_whole() {
        assert_eq!(per_mille(0, 0), 0);
        assert_eq!(per_mille(5, 10), 500);
        assert_eq!(per_mille(15, 10), 1000);
        assert_eq!(per_mille(u64::MAX, u64::MAX), 1000);
    }
}
