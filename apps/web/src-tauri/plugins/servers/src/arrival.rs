//! How the files a server is made of come to this phone, as a person is told it: the words while one
//! is downloaded, waited for and unpacked; one share that only grows over the download and the
//! unpacking; the room both need, asked before anything comes; and why a download can not go on, in
//! plain words. Pure: `carried` does it on the phone.

use std::io;

use localix_code_update::fetch::{Fault, per_mille};

/// What is told while a file is unpacked.
pub const UNPACKING: &str = "Unpacking";
/// What is told while there is no network to go on with.
pub const WAITING: &str = "Waiting for the internet";

/// The thousandths of a step that are its download; the rest is its unpacking.
const COMING: u32 = 730;

/// The most a packed file grows by when it is unpacked: the system's packing makes it five times
/// smaller, and small files take whole blocks.
const GROWS: u64 = 6;

/// Bytes as a person counts them, in millions.
fn megabytes(bytes: u64) -> u64 {
    (bytes + 500_000) / 1_000_000
}

/// What is told while a file comes.
pub fn downloading(have: u64, of: u64) -> String {
    format!("Downloading {} of {} MB", megabytes(have), megabytes(of))
}

/// How much of a step is done, over its download and its unpacking. It never goes back: a download
/// begun anew holds it where it was.
#[derive(Debug, Default)]
pub struct Share {
    top: u32,
}

impl Share {
    fn reach(&mut self, mille: u32) -> (u64, u64) {
        self.top = self.top.max(mille);
        (u64::from(self.top), 1000)
    }

    /// Where it stands with nothing new.
    pub fn now(&mut self) -> (u64, u64) {
        self.reach(0)
    }

    /// With `have` of `of` bytes downloaded.
    pub fn coming(&mut self, have: u64, of: u64) -> (u64, u64) {
        self.reach(per_mille(have, of) * COMING / 1000)
    }

    /// With `read` of `of` packed bytes unpacked, of a file that was downloaded or `carried`.
    pub fn unpacking(&mut self, read: u64, of: u64, carried: bool) -> (u64, u64) {
        let before = if carried { 0 } else { COMING };
        self.reach(before + per_mille(read, of) * (1000 - before) / 1000)
    }
}

/// The room a packed file of `size` bytes still takes, downloaded and unpacked, with `held` of it here
/// and `there` bytes in the place it is unpacked over.
pub fn needs(size: u64, held: u64, there: u64) -> u64 {
    size.saturating_sub(held) + (size * GROWS).saturating_sub(there)
}

/// That `free` bytes are room enough for `needs`; else how much is missing, in a person's words.
pub fn room(free: u64, needs: u64) -> io::Result<()> {
    if free >= needs {
        return Ok(());
    }
    Err(io::Error::other(format!(
        "This phone has {} MB free and this needs {} MB. Make some room, then try again.",
        megabytes(free),
        megabytes(needs)
    )))
}

/// Why a download ended, as a person reads it. What the phone's storage said, and a stop, stay what
/// they are: the run reads those itself.
pub fn ended(fault: Fault) -> io::Error {
    match fault {
        Fault::Refused(status, _) => io::Error::other(format!(
            "The download is not available ({status}). Update Localix Code, then try again."
        )),
        Fault::Differs(_) => io::Error::other(
            "The download is not the file this app expects. Update Localix Code, then try again.",
        ),
        Fault::Offline(_) | Fault::Disk(_) | Fault::Ended(_) => fault.into(),
    }
}

/// What was brought for a server that has an older one to run on: none when it could not be had,
/// whatever the reason, and the server does with its own. A stop ends the step all the same.
pub fn or_its_own<T>(brought: io::Result<T>) -> io::Result<Option<T>> {
    match brought {
        Err(error) if error.kind() != io::ErrorKind::Interrupted => Ok(None),
        brought => brought.map(Some),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_download_is_told_in_whole_megabytes() {
        assert_eq!(
            downloading(32_400_000, 75_408_082),
            "Downloading 32 of 75 MB"
        );
        assert_eq!(downloading(0, 7_548_807), "Downloading 0 of 8 MB");
        assert_eq!(downloading(7_548_807, 7_548_807), "Downloading 8 of 8 MB");
    }

    #[test]
    fn the_share_grows_over_the_download_and_the_unpacking_and_never_goes_back() {
        let mut share = Share::default();
        assert_eq!(share.now(), (0, 1000));
        assert_eq!(share.coming(50, 100), (365, 1000));
        assert_eq!(share.coming(1, 100), (365, 1000), "begun anew");
        assert_eq!(share.now(), (365, 1000));
        assert_eq!(share.coming(100, 100), (730, 1000));
        assert_eq!(share.unpacking(0, 100, false), (730, 1000));
        assert_eq!(share.unpacking(50, 100, false), (865, 1000));
        assert_eq!(share.unpacking(100, 100, false), (1000, 1000));
        let mut carried = Share::default();
        assert_eq!(carried.unpacking(50, 100, true), (500, 1000));
    }

    #[test]
    fn room_is_asked_for_what_is_still_to_come_and_to_unpack() {
        assert_eq!(needs(100, 0, 0), 700);
        assert_eq!(needs(100, 60, 500), 140);
        assert_eq!(needs(100, 100, 9_000), 0, "a repair of a full system");
        assert!(room(700, 700).is_ok());
        let why = room(210_000_000, 527_856_574).err().map(|e| e.to_string());
        assert_eq!(
            why.as_deref(),
            Some(
                "This phone has 210 MB free and this needs 528 MB. Make some room, then try again."
            )
        );
    }

    #[test]
    fn a_server_with_a_localixd_does_with_it_when_a_newer_one_cannot_be_had() -> io::Result<()> {
        assert_eq!(or_its_own(Ok(1))?, Some(1));
        for fault in [
            Fault::Offline("no network".to_owned()),
            Fault::Refused(404, "localixd.gz".to_owned()),
            Fault::Differs("localixd.gz".to_owned()),
            Fault::Disk(io::ErrorKind::StorageFull.into()),
        ] {
            assert_eq!(or_its_own::<()>(Err(ended(fault)))?, None);
        }
        let stopped = ended(Fault::Ended(io::ErrorKind::Interrupted.into()));
        assert!(or_its_own::<()>(Err(stopped)).is_err());
        Ok(())
    }

    #[test]
    fn a_failed_download_reads_as_a_sentence_and_a_full_phone_as_itself() {
        let refused = ended(Fault::Refused(404, "system.tar.zst".to_owned())).to_string();
        assert!(refused.contains("404") && !refused.contains("system.tar"));
        let differs = ended(Fault::Differs("system.tar.zst is larger".to_owned())).to_string();
        assert!(!differs.contains("system.tar"), "{differs}");
        let full = ended(Fault::Disk(io::ErrorKind::StorageFull.into()));
        assert_eq!(full.kind(), io::ErrorKind::StorageFull);
        let stopped = ended(Fault::Ended(io::ErrorKind::Interrupted.into()));
        assert_eq!(stopped.kind(), io::ErrorKind::Interrupted);
    }
}
