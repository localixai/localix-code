//! The folder a call names, as this machine has it: its real path or why it is none, whether it is
//! still the one the call was allowed in, and whether one folder lies in another. Every family
//! whose calls name a folder reads it by these (S2).

use localixd_contracts::access::PathFlavor;
use localixd_contracts::acp::Error;
use localixd_contracts::ext::files::Root;
use serde_json::json;

use crate::access::invalid;
use crate::io::FolderRead;

/// A real path as the root a call names.
pub(crate) fn real_root(folder: String) -> Result<Root, Error> {
    Root::try_from(folder).map_err(|_too_long| Error::internal_error().data("a root too long"))
}

/// The folder a call was allowed in, `decided` by its real path: refused when what is there now
/// leads elsewhere, or is no folder. Nothing was done, so the call may be sent again.
pub(crate) fn same_folder(decided: &str, read: FolderRead) -> Result<String, Error> {
    let now = work_folder(decided, read)?;
    if now == decided {
        Ok(now)
    } else {
        Err(invalid("the folder changed", json!({ "cwd": decided })))
    }
}

/// A root that is not a folder on this machine, by the path as written; the
/// real path of one that is.
pub(crate) fn work_folder(root: &str, read: FolderRead) -> Result<String, Error> {
    match read {
        FolderRead::Real(path) => Ok(path),
        FolderRead::Missing => Err(invalid(
            "no such folder on this machine",
            json!({ "cwd": root }),
        )),
        FolderRead::NotAFolder => Err(invalid("not a folder", json!({ "cwd": root }))),
    }
}

/// Whether a session in `cwd` belongs under `folder`: the folder itself or one inside it by
/// whole components, as this machine writes paths. A project's sessions are those whose folder
/// its folder holds (D87); the client gives each to the project of the longest such folder.
pub(crate) fn under_folder(cwd: &str, folder: &str, paths: PathFlavor) -> bool {
    cwd == folder || paths.within(cwd, folder)
}
