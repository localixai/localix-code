//! The port of the files the daemon keeps and reads: who may use a file (S4: the daemon's are their
//! owner's alone), which file a path is, a read at an offset that moves no cursor, what may be
//! run, and a name that leads to a folder. Each system says these its own way (mode bits, access
//! lists; inodes, file indexes); what the callers need of them is the same. What std's `Metadata`
//! holds on every system (a read-only mark, a kind, a size) is read from it; what it holds on one
//! system alone (who may use a file, which file it is, how many names it has) is asked of the
//! system by the file's path or its open handle.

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

    /// Opens `path` to read, a folder too (whose content is never read through it): what it is
    /// is then the open file's metadata to say, of the very file opened.
    ///
    /// # Errors
    /// What the system said.
    fn open_to_read(path: &Path) -> io::Result<File>;

    /// Opens a regular file at `path` to read without following a trailing link or blocking on a
    /// named pipe, verifying via handle metadata (`fstat`) that the opened target is a regular
    /// file (S2). Returns `Ok(None)` when `path` is a link, folder, named pipe, socket, or device.
    ///
    /// # Errors
    /// What the system said (`NotFound`, permission denied, link loop above `path`).
    fn open_regular_nofollow(path: &Path) -> io::Result<Option<(File, Metadata)>>;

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

    /// Whether only its owner may use the file or folder at `path`, links followed; false when
    /// the system will not say.
    fn is_private(path: &Path) -> bool;

    /// Who may use the file at `path`, as the system writes it (a mode, `0644`, on Unix; an
    /// access list on Windows), for a message a person reads.
    fn describe(path: &Path) -> String;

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

    /// Which file `path` names, links followed.
    ///
    /// # Errors
    /// What the system said (nothing there).
    fn file_id(path: &Path) -> io::Result<FileId>;

    /// Which file the name `path` itself is: a link is the link, not what it points to.
    ///
    /// # Errors
    /// What the system said (nothing there).
    fn entry_id(path: &Path) -> io::Result<FileId>;

    /// Which file `file` is.
    ///
    /// # Errors
    /// What the system said.
    fn open_file_id(file: &File) -> io::Result<FileId>;

    /// How many names the file the name `path` is has (a link is not followed): more than one is
    /// a hard link.
    ///
    /// # Errors
    /// What the system said (nothing there).
    fn links(path: &Path) -> io::Result<u64>;

    /// Whether the file at `path`, which `meta` describes (links followed), may be run as a
    /// program: its mode says so on Unix, its name on Windows.
    fn is_executable(path: &Path, meta: &Metadata) -> bool;

    /// The names a bare `command` is looked for by in a folder of `PATH`, in order: itself on
    /// Unix; on Windows, itself with each extension of a program it lacks.
    fn program_files(command: &str) -> Vec<String>;

    /// The extensions a file runs by as a program, lower-case and without the dot, in the order
    /// a bare name is tried: none on Unix, where its mode says; on Windows those of `PATHEXT` the
    /// system starts (`exe`, `com`, and `cmd`, `bat` through its command interpreter), in its
    /// order, else those four.
    fn program_extensions() -> Vec<String>;

    /// The file at `path` may be run as a program from now on (and read by others, as an
    /// installed program is), where the system marks programs; where it knows them by their
    /// name (Windows), nothing changes.
    ///
    /// # Errors
    /// What the system said.
    fn mark_executable(path: &Path) -> io::Result<()>;

    /// A new name `at` that leads to the folder `to`: a link where the system makes one for any
    /// user (a symbolic link on Unix, a junction on Windows, which needs no privilege), else what
    /// stands in for one. `at` must not be there.
    ///
    /// # Errors
    /// What the system said.
    fn link_folder(to: &Path, at: &Path) -> io::Result<()>;

    /// A new name `at` for what `target`, relative to `at`'s folder, leads to, kept when the
    /// folder that holds both moves whole (an unpacked build's own links): a relative symbolic
    /// link on Unix; on Windows, where a symbolic link needs a privilege a person rarely has, a
    /// copy of the file it leads to (one leading to a folder, outside `root`, or over `limit`
    /// bytes is refused, and any partial destination file is removed). `at` must not be there.
    /// The bytes it wrote: none for a link, the file's for a copy.
    ///
    /// # Errors
    /// What the system said.
    fn link_inside(target: &Path, at: &Path, root: &Path, limit: u64) -> io::Result<u64>;

    /// Removes the file or link at `path`, a link as a link (never what it leads to), a link to a
    /// folder too, which Windows removes as a folder.
    ///
    /// # Errors
    /// What the system said.
    fn unlink(path: &Path) -> io::Result<()>;

    /// The entry at `from` (a file, a folder with what it holds, a link as itself) moved to
    /// `to` on the same volume, in one step of the system's that refuses when anything is at
    /// `to`: no entry made there between a look and the move is written over. Where the system
    /// or the disk has no such step, `to` is looked for first and the move made only if it is
    /// free.
    ///
    /// # Errors
    /// [`io::ErrorKind::AlreadyExists`] when something is at `to`; what the system said.
    fn move_new(from: &Path, to: &Path) -> io::Result<()>;
}
