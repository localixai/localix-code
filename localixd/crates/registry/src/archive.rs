//! What a downloaded build may be and hold: its kind by its address, the members an archive lists
//! (`members`), and the limits on what is fetched and unpacked. The file adapter reads and writes
//! the archive; this decides from its listing, before anything is written.

mod members;

pub use members::check_members;

/// A build's archive is refused above 256 MiB.
pub const ARCHIVE_MAX_BYTES: u64 = 256 * 1024 * 1024;
/// The registry is refused above 16 MiB.
pub const REGISTRY_MAX_BYTES: u64 = 16 * 1024 * 1024;
/// An icon is refused above 16 KiB.
pub const ICON_FETCH_MAX_BYTES: u64 = 16 * 1024;
/// The registry's cache, with the icons kept beside it, stays under 32 MiB.
pub const CACHE_MAX_BYTES: u64 = 32 * 1024 * 1024;
/// The most an archive may unpack to: a small download must not fill the disk.
pub const UNPACKED_MAX_BYTES: u64 = 1024 * 1024 * 1024;
/// The most entries an archive may hold: empty files cost no bytes, but each takes an inode.
pub const UNPACKED_MAX_ENTRIES: usize = 100_000;

/// How a build is packed, as the registry's format names it by the address's end.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ArchiveKind {
    /// A tar, gzip- or bzip2-compressed.
    Tar,
    /// A zip.
    Zip,
    /// The command itself.
    Raw,
}

/// Why a build or an archive is not taken.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ArchiveError {
    /// An installer, which the format does not allow.
    #[error("{0} is an installer, which the registry's format does not allow")]
    Installer(String),
    /// More entries than the limit.
    #[error("the archive holds more than {0} entries")]
    TooMany(usize),
    /// A name that is absolute or climbs out.
    #[error("the archive holds {}, outside its folder", crate::names::quoted(.0))]
    Outside(String),
    /// More bytes unpacked than the limit.
    #[error("the archive unpacks to more than {0} bytes")]
    TooLarge(u64),
    /// A link that leads, or through the archive's other links resolves, outside the folder.
    #[error("the archive holds a link out of its folder: {}", crate::names::quoted(.0))]
    LinkOut(String),
    /// A hard link: it may name a file outside the folder.
    #[error("the archive holds a hard link: {}", crate::names::quoted(.0))]
    HardLink(String),
    /// A member under one of its links, or in a link's place.
    #[error("the archive writes {} through a link", crate::names::quoted(.0))]
    Through(String),
    /// A device, a pipe, a sparse file.
    #[error("the archive holds {}, which is not a file, a folder or a link", crate::names::quoted(.0))]
    NotAFile(String),
    /// A name Windows keeps for a device.
    #[error("the archive holds {}, a device's name on Windows", crate::names::quoted(.0))]
    Device(String),
}

const TAR: [&str; 4] = [".tar.gz", ".tgz", ".tar.bz2", ".tbz2"];
const INSTALLERS: [&str; 6] = [".dmg", ".pkg", ".deb", ".rpm", ".msi", ".appimage"];

/// The path of an address (`new URL(url).pathname`): after the host, before `?` and `#`.
fn pathname(url: &str) -> &str {
    let rest = url.split_once("//").map_or(url, |(_, rest)| rest);
    let cut = rest.find(['/', '\\', '?', '#']).unwrap_or(rest.len());
    let path = match rest.as_bytes().get(cut) {
        Some(b'/' | b'\\') => rest.get(cut..).unwrap_or("/"),
        _ => return "/",
    };
    let end = path.find(['?', '#']).unwrap_or(path.len());
    path.get(..end).unwrap_or(path)
}

/// What the archive at `url` is, by its name.
///
/// # Errors
/// [`ArchiveError::Installer`] for a `.dmg`, `.pkg`, `.deb`, `.rpm`, `.msi` or `.appimage`.
pub fn archive_kind(url: &str) -> Result<ArchiveKind, ArchiveError> {
    let path = pathname(url).to_ascii_lowercase();
    if TAR.iter().any(|suffix| path.ends_with(suffix)) {
        return Ok(ArchiveKind::Tar);
    }
    if path
        .strip_suffix("zip")
        .is_some_and(|rest| rest.ends_with('.'))
    {
        return Ok(ArchiveKind::Zip);
    }
    if INSTALLERS.iter().any(|suffix| path.ends_with(suffix)) {
        return Err(ArchiveError::Installer(url.to_owned()));
    }
    Ok(ArchiveKind::Raw)
}

/// A name that is absolute on some system: from a root, either separator, or a drive (`C:`).
fn absolute(name: &str) -> bool {
    let bytes = name.as_bytes();
    let drive = bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':';
    name.starts_with('/') || name.starts_with('\\') || drive
}

/// A member name that is absolute or climbs out with `..`, on either kind of separator.
#[must_use]
pub fn unsafe_name(name: &str) -> bool {
    absolute(name) || name.split(['/', '\\']).any(|part| part == "..")
}

/// A cap's size as a person reads it: whole MiB from 1 MiB, else KiB.
#[must_use]
pub fn size_text(bytes: u64) -> String {
    const MIB: u64 = 1024 * 1024;
    if bytes >= MIB {
        let whole = bytes.saturating_add(MIB / 2) / MIB;
        format!("{whole} MiB")
    } else {
        // `bytes / 1024` in JavaScript: a double, printed shortest as both languages print one.
        let kib = f64::from(u32::try_from(bytes).unwrap_or(u32::MAX)) / 1024.0;
        format!("{kib} KiB")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kinds_by_the_address() {
        assert_eq!(
            archive_kind("https://e.example/a.TAR.GZ?x=1"),
            Ok(ArchiveKind::Tar)
        );
        assert_eq!(
            archive_kind("https://e.example/a.tbz2"),
            Ok(ArchiveKind::Tar)
        );
        assert_eq!(
            archive_kind("https://e.example/a.zip#f"),
            Ok(ArchiveKind::Zip)
        );
        assert_eq!(
            archive_kind("https://e.example/download/agent-linux"),
            Ok(ArchiveKind::Raw)
        );
        assert!(archive_kind("https://e.example/Agent.dmg").is_err());
        assert_eq!(archive_kind("https://e.example"), Ok(ArchiveKind::Raw));
        assert_eq!(
            archive_kind("https://e.example?next=/Agent.dmg"),
            Ok(ArchiveKind::Raw)
        );
        assert_eq!(
            archive_kind("https://e.example#/foo.tar.gz"),
            Ok(ArchiveKind::Raw)
        );
    }

    #[test]
    fn names_outside_the_folder_are_unsafe() {
        for bad in ["/etc/x", "../x", "a/../../x", "a\\..\\x", "C:x", "\\x"] {
            assert!(unsafe_name(bad), "{bad}");
        }
        for good in ["bin/agent", "bin/", "a..b", "./x"] {
            assert!(!unsafe_name(good), "{good}");
        }
    }

    #[test]
    fn sizes_are_said_in_whole_mib_else_kib() {
        assert_eq!(size_text(ARCHIVE_MAX_BYTES), "256 MiB");
        assert_eq!(size_text(ICON_FETCH_MAX_BYTES), "16 KiB");
        assert_eq!(size_text(64), "0.0625 KiB");
    }
}
