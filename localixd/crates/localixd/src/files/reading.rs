//! A file found for a device that reads it on the go ([`crate::reading`]), as `files/read` finds
//! one: the root read to its real path first, the device's grant asked of that path (S1), and the
//! file kept inside the root, out of the daemon's own folder and never through a link ([`Place`],
//! S2).

use std::path::Path;
use std::sync::Arc;

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ext::files::FilesErrorKind;
use localixd_contracts::wire::Count;
use localixd_core::{FilesFailure, FolderRead};
use localixd_fs::tree::OpenFile;

use super::place::{Place, folder};
use crate::own::Own;
use crate::reading::{Asked, Finder, Found, NotFound, Stamp, may_read};

/// Finds files for the devices of the daemon whose own folder is `home`.
#[must_use]
pub fn finder(home: &Path) -> Finder {
    let own = Arc::new(Own::new(home));
    Arc::new(move |asked, grant| find(asked, grant, Arc::clone(&own)))
}

fn find(asked: &Asked, grant: Option<&DeviceGrant>, own: Arc<Own>) -> Result<Found, NotFound> {
    if (crate::platform::paths().normal(asked.root.as_str())).is_none() {
        return Err(NotFound::Unnamed);
    }
    let FolderRead::Real(root) = folder(Path::new(asked.root.as_str())) else {
        return Err(NotFound::Missing);
    };
    if !may_read(grant, &root) {
        return Err(NotFound::Denied);
    }
    let place = Place::new(&root, Some(own));
    let at = (place.file(asked.path.as_str())).map_err(|failure| why(&failure))?;
    let file =
        OpenFile::at(&at.real, asked.first()).map_err(|error| why(&place.told(&[&at], &error)))?;
    let stamp = Stamp {
        size: Count::new(file.size()).map_err(|_past| NotFound::Unread)?,
        modified: file.modified(),
    };
    Ok(Found {
        bytes: asked.bytes_of(file.size()),
        file,
        root,
        stamp,
    })
}

/// Why a file is not read where a files call would be refused `failure`.
const fn why(failure: &FilesFailure) -> NotFound {
    match failure {
        FilesFailure::Refused { kind, .. } => match kind {
            FilesErrorKind::Outside => NotFound::Denied,
            FilesErrorKind::Missing
            | FilesErrorKind::NotAFile
            | FilesErrorKind::NotAFolder
            | FilesErrorKind::Exists
            | FilesErrorKind::NotEmpty
            | FilesErrorKind::Conflict => NotFound::Missing,
        },
        FilesFailure::Failed(_) => NotFound::Unread,
    }
}
