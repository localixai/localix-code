//! How a git call's failure is said to a client, in ACP's codes with the SDK's wording: git's own
//! refusal, a hidden path, a failure of the machine as the daemon's own internal error.

use localixd_contracts::acp::Error;
use localixd_contracts::ext::files::FilesErrorKind;
use localixd_contracts::ext::git::GIT_REFUSED;
use serde_json::json;

use crate::access::{internal_details, invalid};
use crate::io::GitFailure;

/// A git call that did not end with an answer: git's refusal
/// as `-32011`, a hidden path as `-32602` naming it `outside`.
pub(super) fn git_failure(failure: &GitFailure) -> Error {
    match failure {
        GitFailure::Refused(refusal) => {
            let data = serde_json::to_value(refusal).unwrap_or_default();
            Error::new(GIT_REFUSED, refusal.message.clone()).data(data)
        }
        GitFailure::Hidden { path } => invalid(
            &format!("outside: {path}"),
            json!({ "path": path, "kind": FilesErrorKind::Outside }),
        ),
        GitFailure::Failed(words) => internal_details(words),
    }
}
