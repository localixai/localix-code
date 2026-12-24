//! A small file kept whole: written aside and renamed into place, so a reader or a next run finds
//! the old one or the new one and never a part.

use std::fs;
use std::io;
use std::os::unix::fs::PermissionsExt as _;
use std::path::Path;

/// Writes `bytes` at `path` whole; a `secret` is for the app's own user alone.
pub(crate) fn write_whole(path: &Path, bytes: &[u8], secret: bool) -> io::Result<()> {
    let aside = path.with_extension("part");
    fs::write(&aside, bytes)?;
    if secret {
        fs::set_permissions(&aside, fs::Permissions::from_mode(0o600))?;
    }
    fs::rename(aside, path)
}
