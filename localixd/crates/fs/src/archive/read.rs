//! An archive's members in order, each with its mode and its bytes to read: a tar (plain,
//! gzip or bzip2, told by its first bytes) or a zip (stored or deflated members). Both passes of
//! the archive, the listing and the unpack, read through this one walk.

use std::fs::File;
use std::io::{self, BufRead as _, BufReader, Read};
use std::path::Path;

use localixd_contracts::archive::{Member, MemberKind};

use super::{Bounds, Packing};
use crate::builds::Unpacked;

/// The most of a zip link's target read: a path, never a file.
const LINK_MAX_BYTES: u64 = 4096;

/// What a member's mode is when the archive states none: a file anyone may read.
const PLAIN: u32 = 0o644;

/// The most a tar's stream holds beyond its members' bytes, per member: its header, an
/// extension's header and name (a long name, pax records), and the padding to a block.
const PER_MEMBER: u64 = 4 * 512 + 4096;

/// A tar's unpacked stream, refused past `left` bytes (S6): a name or an extension the reader
/// keeps whole is read into memory, so nothing it reads may be larger than the bounds allow.
struct Capped<R> {
    inner: R,
    left: u64,
}

impl<R: Read> Read for Capped<R> {
    fn read(&mut self, into: &mut [u8]) -> io::Result<usize> {
        let read = self.inner.read(into)?;
        let taken = u64::try_from(read).unwrap_or(u64::MAX);
        self.left = self
            .left
            .checked_sub(taken)
            .ok_or_else(|| io::Error::new(io::ErrorKind::FileTooLarge, "more than its bounds"))?;
        Ok(read)
    }
}

/// What the visit says after one member: go on, or stop here (a listing past its bounds).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Next {
    /// Read the next member.
    More,
    /// Read no more.
    Stop,
}

/// One member as the walk hands it on: what it is, its mode bits, and its bytes.
pub(super) type Visit<'a> = dyn FnMut(Member, u32, &mut dyn Read) -> Result<Next, Unpacked> + 'a;

fn unreadable(error: impl std::fmt::Display) -> Unpacked {
    Unpacked::Unreadable(error.to_string())
}

/// A tar reader's error: past the stream's cap is more bytes than `bounds`, else unreadable.
fn tar_error(error: &io::Error, bounds: Bounds) -> Unpacked {
    if error.kind() == io::ErrorKind::FileTooLarge {
        Unpacked::TooLarge(bounds.bytes)
    } else {
        unreadable(error)
    }
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

/// Walks every member of the archive at `file`, in order, until `visit` says stop.
///
/// # Errors
/// [`Unpacked::Unreadable`] when the archive cannot be read; what `visit` returns.
pub(super) fn walk(
    packing: Packing,
    file: &Path,
    bounds: Bounds,
    visit: &mut Visit<'_>,
) -> Result<(), Unpacked> {
    let opened = File::open(file).map_err(|source| Unpacked::Io {
        path: file.to_owned(),
        source,
    })?;
    match packing {
        Packing::Tar => tar(opened, bounds, visit),
        Packing::Zip => zip(opened, visit),
    }
}

/// The tar's stream, unpacked from gzip or bzip2 when its first bytes say so.
fn decoded(file: File) -> io::Result<Box<dyn Read>> {
    let mut buffered = BufReader::new(file);
    let head = buffered.fill_buf()?;
    Ok(if head.starts_with(&[0x1f, 0x8b]) {
        Box::new(flate2::bufread::MultiGzDecoder::new(buffered))
    } else if head.starts_with(b"BZh") {
        Box::new(bzip2::bufread::MultiBzDecoder::new(buffered))
    } else {
        Box::new(buffered)
    })
}

fn tar(file: File, bounds: Bounds, visit: &mut Visit<'_>) -> Result<(), Unpacked> {
    let members = u64::try_from(bounds.entries)
        .unwrap_or(u64::MAX)
        .saturating_add(2);
    let capped = Capped {
        inner: decoded(file).map_err(unreadable)?,
        left: bounds
            .bytes
            .saturating_add(members.saturating_mul(PER_MEMBER)),
    };
    let mut archive = tar::Archive::new(capped);
    let failed = |error: io::Error| tar_error(&error, bounds);
    for entry in archive.entries().map_err(failed)? {
        let mut entry = entry.map_err(failed)?;
        let header = entry.header();
        let (kind, mode) = (header.entry_type(), header.mode().unwrap_or(PLAIN));
        if kind.is_pax_global_extensions() {
            // Defaults for the members after it (`git archive` writes its commit there): no member.
            continue;
        }
        let name = text(&entry.path_bytes());
        let linked = entry.link_name_bytes().map(|target| text(&target));
        let kind = match linked {
            Some(target) if kind.is_symlink() => MemberKind::Link { target },
            Some(target) if kind.is_hard_link() => MemberKind::HardLink { target },
            _ if kind.is_dir() => MemberKind::Folder,
            _ if kind.is_file() => MemberKind::File {
                bytes: entry.size(),
            },
            _ => MemberKind::Other,
        };
        if visit(Member { name, kind }, mode, &mut entry)? == Next::Stop {
            break;
        }
    }
    Ok(())
}

fn zip(file: File, visit: &mut Visit<'_>) -> Result<(), Unpacked> {
    let mut archive = zip::ZipArchive::new(file).map_err(unreadable)?;
    for at in 0..archive.len() {
        let mut entry = archive.by_index(at).map_err(unreadable)?;
        let name = entry.name().map_err(unreadable)?.into_owned();
        let mode = entry.unix_mode().unwrap_or(PLAIN);
        let kind = if entry.is_symlink() {
            let mut target = Vec::new();
            (&mut entry)
                .take(LINK_MAX_BYTES)
                .read_to_end(&mut target)
                .map_err(unreadable)?;
            MemberKind::Link {
                target: text(&target),
            }
        } else if entry.is_dir() {
            MemberKind::Folder
        } else {
            MemberKind::File {
                bytes: entry.size(),
            }
        };
        if visit(Member { name, kind }, mode, &mut entry)? == Next::Stop {
            break;
        }
    }
    Ok(())
}
