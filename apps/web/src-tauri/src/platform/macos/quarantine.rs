//! The mark macOS keeps on a file that came from elsewhere (`com.apple.quarantine`): with it the
//! system assesses an app, a package or a disk image the first time it is opened and tells the
//! person it was downloaded, as it does for a browser's downloads. What a person downloads from
//! another computer carries it (`downloads.rs`); what the app writes of its own does not.

use std::fs::File;
use std::io;
use std::time::{SystemTime, UNIX_EPOCH};

use rustix::fs::{XattrFlags, fsetxattr};
use rustix::io::Errno;

const NAME: &str = "com.apple.quarantine";

/// Marks `file` as downloaded now by the app. A volume that keeps no such marks takes the file
/// without one.
pub(crate) fn mark(file: &File) -> io::Result<()> {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_secs());
    let value = format!("0081;{now:08x};Localix Code;");
    settled(fsetxattr(file, NAME, value.as_bytes(), XattrFlags::empty()))
}

/// How the marking ended: a volume without extended attributes is no failure.
fn settled(done: Result<(), Errno>) -> io::Result<()> {
    match done {
        Err(Errno::NOTSUP | Errno::OPNOTSUPP) => Ok(()),
        done => Ok(done?),
    }
}

#[cfg(test)]
mod tests {
    use rustix::io::Errno;

    use super::settled;

    #[test]
    fn only_a_volume_that_keeps_no_marks_takes_a_file_without_one() {
        assert!(settled(Ok(())).is_ok());
        assert!(settled(Err(Errno::NOTSUP)).is_ok());
        assert!(settled(Err(Errno::IO)).is_err());
        assert!(settled(Err(Errno::ACCESS)).is_err());
    }
}
