//! What a release of localixd is held to: its version (three numbers), the checksum its list of
//! checksums names for a file, and a file's own SHA-256 to compare with it. Pure but for the
//! file read.

use std::io::Read;
use std::path::Path;

use sha2::{Digest, Sha256};

/// A release's version: three numbers. A pre-release has none, and is never installed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub(crate) struct Version(pub(crate) u32, pub(crate) u32, pub(crate) u32);

impl Version {
    /// Read from a tag or a build's own version: `v0.1.5`, `0.1.5`, `0.1.5+4089808-1794411590`
    /// (the mark after `+` is the build's, of the same version).
    pub(crate) fn read(text: &str) -> Option<Self> {
        let text = text.strip_prefix('v').unwrap_or(text);
        let text = text.split_once('+').map_or(text, |(version, _)| version);
        let mut parts = text.split('.').map(|part| {
            let digits = !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit());
            digits.then(|| part.parse::<u32>().ok()).flatten()
        });
        let version = Self(parts.next()??, parts.next()??, parts.next()??);
        parts.next().is_none().then_some(version)
    }
}

impl std::fmt::Display for Version {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}.{}.{}", self.0, self.1, self.2)
    }
}

/// The checksum `sums` (a release's SHA256SUMS) lists for the file named `name`: 64 hex digits.
pub(crate) fn checksum(sums: &str, name: &str) -> Option<String> {
    sums.lines().find_map(|line| {
        let (sum, file) = line.split_once(char::is_whitespace)?;
        let file = file.trim_start().trim_start_matches('*');
        let whole = sum.len() == 64 && sum.bytes().all(|byte| byte.is_ascii_hexdigit());
        (file == name && whole).then(|| sum.to_ascii_lowercase())
    })
}

/// The SHA-256 of `file`, as hex.
pub(crate) fn sha256(file: &Path) -> Result<String, String> {
    let failed = |why: std::io::Error| format!("{}: {why}", file.display());
    let mut file_read = std::fs::File::open(file).map_err(failed)?;
    let mut hasher = Sha256::new();
    let mut part = vec![0; 1 << 16];
    loop {
        match file_read.read(&mut part).map_err(failed)? {
            0 => break,
            read => hasher.update(part.get(..read).unwrap_or_default()),
        }
    }
    let hex = hasher
        .finalize()
        .iter()
        .fold(String::new(), |mut hex, byte| {
            use std::fmt::Write as _;
            let _ = write!(hex, "{byte:02x}");
            hex
        });
    Ok(hex)
}

#[cfg(test)]
#[path = "version_tests.rs"]
mod tests;
