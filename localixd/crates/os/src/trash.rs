//! The port of the system's trash: where a person's deleted file waits until they put it back or
//! empty it. A client's delete from a tree of files goes there (`files/delete` with `trash`), as
//! the system's own file manager would put it, so the person can take it back.

use std::collections::BTreeMap;
use std::io;
use std::path::Path;

/// The trash of the person whose home an environment names, on this system.
pub trait Trash {
    /// `path` (a file, a folder with what it holds, or a link as the link) moved to the trash
    /// of the person whose home and settings `env` names, where the system's file manager shows
    /// it and puts it back.
    ///
    /// # Errors
    /// Nothing at `path`; no trash `env` names, or none on `path`'s volume; what the system said.
    fn trash(path: &Path, env: &BTreeMap<String, String>) -> io::Result<()>;
}
