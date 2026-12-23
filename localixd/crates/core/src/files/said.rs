//! How the files calls' failures are said to a client, in ACP's codes with the SDK's wording: a refusal's kind in its data, a failure of the machine the daemon's own internal error.

use localixd_contracts::acp::Error;
use localixd_contracts::ext::files::{FILE_CONFLICT, FilesErrorKind};
use serde_json::json;

use crate::access::{internal_details, invalid};
use crate::io::FilesFailure;

/// A refusal's kind as its data says it.
fn kind_name(kind: FilesErrorKind) -> serde_json::Value {
    serde_json::to_value(kind).unwrap_or_default()
}

/// A files refusal: `-32602`, `missing` as ACP's resource not found, `conflict` as
/// `-32010`.
pub(crate) fn files_refusal(kind: FilesErrorKind, path: &str) -> Error {
    let data = json!({ "path": path, "kind": kind_name(kind) });
    match kind {
        FilesErrorKind::Outside => invalid("the path leaves the folder", data),
        FilesErrorKind::NotAFile => invalid("not a file", data),
        FilesErrorKind::NotAFolder => invalid("not a folder", data),
        FilesErrorKind::Exists => invalid("something by that name is already there", data),
        FilesErrorKind::NotEmpty => invalid("the folder is not empty", data),
        FilesErrorKind::Missing if path.is_empty() => Error::new(-32002, "Resource not found"),
        FilesErrorKind::Missing => {
            Error::new(-32002, format!("Resource not found: {path}")).data(json!({ "uri": path }))
        }
        FilesErrorKind::Conflict => {
            Error::new(FILE_CONFLICT, "the file changed since the version given").data(data)
        }
    }
}

/// A files call that did not do it.
pub(crate) fn files_failure(failure: &FilesFailure) -> Error {
    match failure {
        FilesFailure::Refused { kind, path } => files_refusal(*kind, path),
        FilesFailure::Failed(words) => internal_details(words),
    }
}
