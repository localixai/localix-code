//! [`PrivateFiles`] on Windows: who may use a file is its access list (the daemon's are a
//! protected list with its owner alone, S4: `security.rs`), what a write keeps of a replaced file
//! is its read-only mark, a file is its volume's serial number and its index on the volume, a
//! read at an offset puts the cursor back where it was, a program is known by its name's
//! extension, and a folder is linked to by a junction (`junction.rs`), which any user may make.

use std::fs::{self, File, Metadata, OpenOptions};
use std::io::{self, Read as _, Seek as _, SeekFrom};
use std::os::windows::fs::{FileExt as _, MetadataExt as _, OpenOptionsExt as _};
use std::os::windows::io::{AsHandle as _, AsRawHandle as _};
use std::path::Path;

use windows_sys::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_REPARSE_POINT,
    FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_DELETE, FILE_SHARE_READ,
    FILE_SHARE_WRITE, GetFileInformationByHandle, READ_CONTROL, ReOpenFile, WRITE_DAC,
};

use super::Windows;
use super::handle::{check, owned};
use super::security::{Kind, OwnerOnly, only_mine};
use crate::files::{FileId, PrivateFiles};

/// Every sharing a handle opened here allows: it never stands in another's way.
const SHARE_ALL: u32 = FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE;

/// The extensions of a file the system starts as a program, the order a bare name is tried in
/// when `PATHEXT` names none of them. (`PATHEXT` may name more, `js` or `vbs`, which only a script
/// host runs: those are no program here.)
const PROGRAMS: [&str; 4] = ["exe", "cmd", "bat", "com"];

/// `pathext` (`.COM;.EXE;.BAT;…`) as the extensions it names that the system starts, in its
/// order, each once; [`PROGRAMS`] when it names none.
fn programs_of(pathext: Option<&str>) -> Vec<String> {
    let mut found: Vec<String> = Vec::with_capacity(PROGRAMS.len());
    for named in pathext.unwrap_or_default().split(';') {
        let extension = named.trim().trim_start_matches('.').to_ascii_lowercase();
        if PROGRAMS.contains(&extension.as_str()) && !found.contains(&extension) {
            found.push(extension);
        }
    }
    if found.is_empty() {
        found = PROGRAMS.map(str::to_owned).to_vec();
    }
    found
}

/// Whether `path` has one of the `programs` extensions, in any case.
fn runs(path: &Path, programs: &[String]) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            programs
                .iter()
                .any(|program| program.eq_ignore_ascii_case(extension))
        })
}

/// The facts of the file `path` names, by a handle that asks for no access to its content (a
/// folder too); the name itself when `itself`, else what a link leads to.
fn facts(path: &Path, itself: bool) -> io::Result<BY_HANDLE_FILE_INFORMATION> {
    let flags = if itself {
        FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT
    } else {
        FILE_FLAG_BACKUP_SEMANTICS
    };
    let file = OpenOptions::new()
        .access_mode(0)
        .share_mode(SHARE_ALL)
        .custom_flags(flags)
        .open(path)?;
    file_facts(&file)
}

/// The facts of an open file.
fn file_facts(file: &File) -> io::Result<BY_HANDLE_FILE_INFORMATION> {
    let mut found = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the handle is open for the call; `found` is written whole on success.
    check(unsafe { GetFileInformationByHandle(file.as_raw_handle(), &raw mut found) })?;
    Ok(found)
}

/// Which file the facts describe.
fn id(found: &BY_HANDLE_FILE_INFORMATION) -> FileId {
    FileId {
        device: u64::from(found.dwVolumeSerialNumber),
        index: (u64::from(found.nFileIndexHigh) << 32) | u64::from(found.nFileIndexLow),
    }
}

/// The open file, owned alone from now: its access list replaced through a second handle to the
/// same file that may change it (the first may not), so no path is looked up again.
fn private_handle(file: &File) -> io::Result<()> {
    // SAFETY: the first handle is open for the call; the second is owned by `OwnedHandle`.
    let again = unsafe {
        owned(ReOpenFile(
            file.as_raw_handle(),
            WRITE_DAC | READ_CONTROL,
            SHARE_ALL,
            0,
        ))
    }?;
    OwnerOnly::new(Kind::File)?.apply_to_handle(again.as_handle())
}

/// Removes a newly created destination file when dropped unless explicitly kept.
struct RemoveOnDrop<'a> {
    path: &'a Path,
    keep: bool,
}

impl Drop for RemoveOnDrop<'_> {
    fn drop(&mut self) {
        if !self.keep {
            let _removed = fs::remove_file(self.path);
        }
    }
}

impl PrivateFiles for Windows {
    /// Whether the file is read-only: what a write keeps of the file it replaces. Who else may
    /// use it is its folder's to say, which a new file inherits.
    type Access = bool;

    const ORDINARY: bool = false;

    fn access(meta: &Metadata) -> bool {
        meta.permissions().readonly()
    }

    fn set_access(file: &File, access: bool) -> io::Result<()> {
        let mut permissions = file.metadata()?.permissions();
        permissions.set_readonly(access);
        file.set_permissions(permissions)
    }

    fn open_with(options: &mut OpenOptions, path: &Path, access: bool) -> io::Result<File> {
        let file = options.open(path)?;
        if access {
            Self::set_access(&file, access)?;
        }
        Ok(file)
    }

    fn open_to_read(path: &Path) -> io::Result<File> {
        // A folder opens only with backup semantics, which a file ignores.
        OpenOptions::new()
            .read(true)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
            .open(path)
    }

    fn open_regular_nofollow(path: &Path) -> io::Result<Option<(File, Metadata)>> {
        let file = OpenOptions::new()
            .read(true)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS)
            .open(path)?;
        let info = file_facts(&file)?;
        if info.dwFileAttributes & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_DIRECTORY) != 0 {
            return Ok(None);
        }
        let meta = file.metadata()?;
        if !meta.is_file() {
            return Ok(None);
        }
        Ok(Some((file, meta)))
    }

    fn open_private(options: &mut OpenOptions, path: &Path) -> io::Result<File> {
        let made = fs::symlink_metadata(path).is_err();
        let file = options.open(path)?;
        if made {
            private_handle(&file)?;
        }
        Ok(file)
    }

    fn make_private(path: &Path) -> io::Result<()> {
        OwnerOnly::new(Kind::File)?.apply_to_path(path)
    }

    fn make_file_private(file: &File) -> io::Result<()> {
        private_handle(file)
    }

    fn is_private(path: &Path) -> bool {
        only_mine(path).unwrap_or(false)
    }

    fn describe(path: &Path) -> String {
        super::security::describe(path).unwrap_or_else(|error| error.to_string())
    }

    fn own_folder(path: &Path) -> io::Result<()> {
        fs::create_dir_all(path)?;
        if only_mine(path)? {
            return Ok(());
        }
        OwnerOnly::new(Kind::Folder)?.apply_to_path(path)
    }

    fn private_folders(path: &Path) -> io::Result<()> {
        let missing: Vec<&Path> = path.ancestors().take_while(|at| !at.exists()).collect();
        fs::create_dir_all(path)?;
        let owner_only = OwnerOnly::new(Kind::Folder)?;
        // Made from the top down, each new one is its owner's alone.
        for folder in missing.into_iter().rev() {
            owner_only.apply_to_path(folder)?;
        }
        Ok(())
    }

    fn new_private_folder(path: &Path) -> io::Result<()> {
        fs::create_dir(path)?;
        OwnerOnly::new(Kind::Folder)?.apply_to_path(path)
    }

    fn read_at(file: &File, into: &mut [u8], offset: u64) -> io::Result<usize> {
        // The system's read at an offset moves the cursor: it is put back.
        let mut reader = file;
        let at = reader.stream_position()?;
        let read = file.seek_read(into, offset);
        reader.seek(SeekFrom::Start(at))?;
        read
    }

    fn file_id(path: &Path) -> io::Result<FileId> {
        facts(path, false).map(|found| id(&found))
    }

    fn entry_id(path: &Path) -> io::Result<FileId> {
        facts(path, true).map(|found| id(&found))
    }

    fn open_file_id(file: &File) -> io::Result<FileId> {
        file_facts(file).map(|found| id(&found))
    }

    fn links(path: &Path) -> io::Result<u64> {
        facts(path, true).map(|found| u64::from(found.nNumberOfLinks))
    }

    fn is_executable(path: &Path, meta: &Metadata) -> bool {
        meta.is_file() && runs(path, &Self::program_extensions())
    }

    fn program_files(command: &str) -> Vec<String> {
        let programs = Self::program_extensions();
        if runs(Path::new(command), &programs) {
            return vec![command.to_owned()];
        }
        programs
            .iter()
            .map(|extension| format!("{command}.{extension}"))
            .collect()
    }

    fn program_extensions() -> Vec<String> {
        programs_of(std::env::var("PATHEXT").ok().as_deref())
    }

    fn mark_executable(path: &Path) -> io::Result<()> {
        // A program is known by its name: there is nothing to mark, only a file to be there.
        fs::metadata(path).map(drop)
    }

    fn link_folder(to: &Path, at: &Path) -> io::Result<()> {
        super::junction::make(to, at)
    }

    fn link_inside(target: &Path, at: &Path, root: &Path, limit: u64) -> io::Result<u64> {
        let from = at.parent().unwrap_or_else(|| Path::new(".")).join(target);
        let real_root = fs::canonicalize(root)?;
        let real_from = fs::canonicalize(&from)?;
        if real_from.strip_prefix(&real_root).is_err() {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "a link target leaves its root",
            ));
        }
        let opened = File::open(&real_from)?;
        if opened.metadata()?.is_dir() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "a link to a folder, which Windows makes only with a privilege",
            ));
        }
        // `create_new` first, so a name already there is refused, never written over.
        let dest = OpenOptions::new().write(true).create_new(true).open(at)?;
        let mut guard = RemoveOnDrop {
            path: at,
            keep: false,
        };
        let mut dest = dest;
        let wrote = io::copy(&mut opened.take(limit.saturating_add(1)), &mut dest)?;
        drop(dest);
        if wrote > limit {
            return Err(io::Error::new(
                io::ErrorKind::FileTooLarge,
                "a link copy passes its byte limit",
            ));
        }
        guard.keep = true;
        Ok(wrote)
    }

    fn unlink(path: &Path) -> io::Result<()> {
        // A link made as a folder's (a junction, a folder's symbolic link) is a folder's entry.
        let found = fs::symlink_metadata(path)?;
        if found.is_symlink() && found.file_attributes() & FILE_ATTRIBUTE_DIRECTORY != 0 {
            fs::remove_dir(path)
        } else {
            fs::remove_file(path)
        }
    }

    fn move_new(from: &Path, to: &Path) -> io::Result<()> {
        super::moves::move_new(from, to)
    }
}

#[cfg(test)]
mod tests {
    use super::programs_of;

    #[test]
    fn pathext_names_the_programs_the_system_starts_in_its_order() {
        let pathext = ".COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC";
        assert_eq!(programs_of(Some(pathext)), ["com", "exe", "bat", "cmd"]);
        assert_eq!(programs_of(Some(".Cmd; .exe;.cmd")), ["cmd", "exe"]);
        assert_eq!(programs_of(Some(".JS")), ["exe", "cmd", "bat", "com"]);
        assert_eq!(programs_of(None), ["exe", "cmd", "bat", "com"]);
    }
}
