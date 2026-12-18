//! [`PrivateFiles`] on Unix: who may use a file is its mode (0600 for the daemon's files, 0700 for
//! its folders, S4; 0644 for a new file a person's write makes), a file is its device and inode,
//! `pread` reads at an offset, a program has an execute bit, and a folder is linked to by a
//! symbolic link.

use std::fs::{self, DirBuilder, File, Metadata, OpenOptions, Permissions};
use std::io;
use std::os::unix::fs::{
    DirBuilderExt as _, FileExt as _, MetadataExt as _, OpenOptionsExt as _, PermissionsExt as _,
};
use std::path::Path;

use rustix::fs::{Mode, OFlags, open};
use rustix::io::Errno;

use super::Unix;
use crate::files::{FileId, PrivateFiles};

/// A file of the daemon's own: read and written by its owner alone.
const PRIVATE_FILE: u32 = 0o600;
/// A folder of the daemon's own: entered by its owner alone.
const PRIVATE_FOLDER: u32 = 0o700;
/// A program others may run and read.
const EXECUTABLE: u32 = 0o755;
/// The bits of a mode that let another user in.
const OTHERS: u32 = 0o077;
/// The bits that let anyone run a file.
const RUN: u32 = 0o111;

impl PrivateFiles for Unix {
    /// The permission bits of the mode (no set-id or sticky bit is kept).
    type Access = u32;

    const ORDINARY: u32 = 0o644;

    fn access(meta: &Metadata) -> u32 {
        meta.permissions().mode() & 0o777
    }

    fn set_access(file: &File, access: u32) -> io::Result<()> {
        file.set_permissions(Permissions::from_mode(access))
    }

    fn open_with(options: &mut OpenOptions, path: &Path, access: u32) -> io::Result<File> {
        options.mode(access).open(path)
    }

    fn open_to_read(path: &Path) -> io::Result<File> {
        File::open(path)
    }

    fn open_regular_nofollow(path: &Path) -> io::Result<Option<(File, Metadata)>> {
        let flags = OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC;
        let fd = match open(path, flags, Mode::empty()) {
            Ok(fd) => fd,
            Err(Errno::ISDIR) => return Ok(None),
            Err(Errno::LOOP | Errno::MLINK) => {
                if fs::symlink_metadata(path).is_ok_and(|meta| meta.file_type().is_symlink()) {
                    return Ok(None);
                }
                return Err(io::Error::from(Errno::LOOP));
            }
            Err(error @ (Errno::NXIO | Errno::OPNOTSUPP)) => {
                if fs::symlink_metadata(path).is_ok_and(|meta| !meta.is_file()) {
                    return Ok(None);
                }
                return Err(io::Error::from(error));
            }
            Err(error) => return Err(io::Error::from(error)),
        };
        let file = File::from(fd);
        let meta = file.metadata()?;
        if !meta.is_file() {
            return Ok(None);
        }
        Ok(Some((file, meta)))
    }

    fn open_private(options: &mut OpenOptions, path: &Path) -> io::Result<File> {
        options.mode(PRIVATE_FILE).open(path)
    }

    fn make_private(path: &Path) -> io::Result<()> {
        fs::set_permissions(path, Permissions::from_mode(PRIVATE_FILE))
    }

    fn make_file_private(file: &File) -> io::Result<()> {
        file.set_permissions(Permissions::from_mode(PRIVATE_FILE))
    }

    fn is_private(path: &Path) -> bool {
        fs::metadata(path).is_ok_and(|meta| meta.permissions().mode() & OTHERS == 0)
    }

    fn describe(path: &Path) -> String {
        fs::metadata(path).map_or_else(
            |error| error.to_string(),
            |meta| format!("{:04o}", meta.permissions().mode() & 0o777),
        )
    }

    fn own_folder(path: &Path) -> io::Result<()> {
        fs::create_dir_all(path)?;
        fs::set_permissions(path, Permissions::from_mode(PRIVATE_FOLDER))
    }

    fn private_folders(path: &Path) -> io::Result<()> {
        DirBuilder::new()
            .recursive(true)
            .mode(PRIVATE_FOLDER)
            .create(path)
    }

    fn new_private_folder(path: &Path) -> io::Result<()> {
        DirBuilder::new().mode(PRIVATE_FOLDER).create(path)
    }

    fn read_at(file: &File, into: &mut [u8], offset: u64) -> io::Result<usize> {
        file.read_at(into, offset)
    }

    fn file_id(path: &Path) -> io::Result<FileId> {
        fs::metadata(path).map(|meta| id(&meta))
    }

    fn entry_id(path: &Path) -> io::Result<FileId> {
        fs::symlink_metadata(path).map(|meta| id(&meta))
    }

    fn open_file_id(file: &File) -> io::Result<FileId> {
        file.metadata().map(|meta| id(&meta))
    }

    fn links(path: &Path) -> io::Result<u64> {
        fs::symlink_metadata(path).map(|meta| meta.nlink())
    }

    fn is_executable(_path: &Path, meta: &Metadata) -> bool {
        meta.permissions().mode() & RUN != 0
    }

    fn program_files(command: &str) -> Vec<String> {
        vec![command.to_owned()]
    }

    fn program_extensions() -> Vec<String> {
        Vec::new()
    }

    fn mark_executable(path: &Path) -> io::Result<()> {
        fs::set_permissions(path, Permissions::from_mode(EXECUTABLE))
    }

    fn link_folder(to: &Path, at: &Path) -> io::Result<()> {
        std::os::unix::fs::symlink(to, at)
    }

    fn link_inside(target: &Path, at: &Path, _root: &Path, _limit: u64) -> io::Result<u64> {
        std::os::unix::fs::symlink(target, at).map(|()| 0)
    }

    fn unlink(path: &Path) -> io::Result<()> {
        fs::remove_file(path)
    }

    fn move_new(from: &Path, to: &Path) -> io::Result<()> {
        super::moves::move_new(from, to)
    }
}

/// Which file `meta` describes: its device and inode.
fn id(meta: &Metadata) -> FileId {
    FileId {
        device: meta.dev(),
        index: meta.ino(),
    }
}
