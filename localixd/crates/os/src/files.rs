//! The port of the files the daemon keeps and reads: who may use a file (S4: the daemon's are their
//! owner's alone), which file a path is, a read at an offset that moves no cursor, what may be
//! run, and a name that leads to a folder. Each system says these its own way (mode bits, access
//! lists; inodes, file indexes); what the callers need of them is the same.

use std::fmt::Debug;
use std::fs::{File, Metadata, OpenOptions};
use std::io;
use std::path::Path;

/// Which file a path is, on the machine: the same pair is the same file, whatever its name now.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct FileId {
    /// The device or volume it is on.
    pub device: u64,
    /// Its number on that device.
    pub index: u64,
}

/// Files and folders as this system has them.
pub trait PrivateFiles {
    /// Who may use a file and how, as the system keeps it: kept from a file a write replaces.
    type Access: Copy + Debug + Eq;

    /// What a new file a person's write makes is given: theirs to change, others' to read.
    const ORDINARY: Self::Access;

    /// Who may use the file `meta` describes, links followed by whoever read it.
    fn access(meta: &Metadata) -> Self::Access;

    /// The open file is given `access`, whatever the process's defaults made it.
    ///
    /// # Errors
    /// What the system said.
    fn set_access(file: &File, access: Self::Access) -> io::Result<()>;

    /// Opens `path` with `options`; a file it makes is given `access`.
    ///
    /// # Errors
    /// What the system said.
    fn open_with(options: &mut OpenOptions, path: &Path, access: Self::Access) -> io::Result<File>;

    /// Opens `path` with `options`; a file it makes is its owner's alone (S4).
    ///
    /// # Errors
    /// What the system said.
    fn open_private(options: &mut OpenOptions, path: &Path) -> io::Result<File>;

    /// The file at `path` becomes its owner's alone.
    ///
    /// # Errors
    /// What the system said (not its owner, gone).
    fn make_private(path: &Path) -> io::Result<()>;

    /// The open file becomes its owner's alone: a file swapped in at its path is never touched.
    ///
    /// # Errors
    /// What the system said (not its owner).
    fn make_file_private(file: &File) -> io::Result<()>;

    /// Whether only its owner may use the file or folder `meta` describes.
    fn is_private(meta: &Metadata) -> bool;

    /// Who may use it, as the system writes it (a mode, `0644`, on Unix), for a message a person
    /// reads.
    fn describe(meta: &Metadata) -> String;

    /// `path` and the folders above it made, and `path` made its owner's alone, narrowed when
    /// wider (the daemon's folders, S4).
    ///
    /// # Errors
    /// What the system said.
    fn own_folder(path: &Path) -> io::Result<()>;

    /// What is missing of `path` made, each new folder its owner's alone; what is there is left.
    ///
    /// # Errors
    /// What the system said.
    fn private_folders(path: &Path) -> io::Result<()>;

    /// One new folder at `path`, its parent there, its owner's alone.
    ///
    /// # Errors
    /// [`io::ErrorKind::AlreadyExists`] when something is there; what the system said.
    fn new_private_folder(path: &Path) -> io::Result<()>;

    /// Reads into `into` from `offset` of `file`, its cursor not moved: how many bytes came.
    ///
    /// # Errors
    /// What the system said.
    fn read_at(file: &File, into: &mut [u8], offset: u64) -> io::Result<usize>;

    /// Which file `meta` describes.
    fn file_id(meta: &Metadata) -> FileId;

    /// How many names the file has: more than one is a hard link.
    fn links(meta: &Metadata) -> u64;

    /// Whether the file `meta` describes may be run as a program.
    fn is_executable(meta: &Metadata) -> bool;

    /// The file at `path` may be run as a program from now on (and read by others, as an
    /// installed program is).
    ///
    /// # Errors
    /// What the system said.
    fn mark_executable(path: &Path) -> io::Result<()>;

    /// A new name `at` that leads to the folder `to`: a link where the system makes one for any
    /// user, else what stands in for one. `at` must not be there.
    ///
    /// # Errors
    /// What the system said.
    fn link_folder(to: &Path, at: &Path) -> io::Result<()>;
}
