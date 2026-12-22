//! What `link --status` learns of a running daemon: whether one answers on the folder's socket,
//! and what its `link.status.json` says now.

use std::path::Path;
use std::time::Duration;

use localixd_link::status::LinkStatus;
use localixd_transport::Socket;

use crate::link::files;

/// How long a daemon may take to answer on its socket before it counts as not running.
const ANSWER_WITHIN: Duration = Duration::from_millis(300);

/// Whether a daemon answers on the folder's socket now.
pub(super) async fn answers(home: &Path) -> bool {
    let socket = crate::autostart::socket(home);
    let connect = Socket::connect(&socket, 1024);
    matches!(
        tokio::time::timeout(ANSWER_WITHIN, connect).await,
        Ok(Ok(_))
    )
}

/// What the running daemon's status file says now; anything unreadable is no status.
pub(super) fn read_status(home: &Path) -> Option<LinkStatus> {
    let text = std::fs::read_to_string(home.join(files::LINK_STATUS)).ok()?;
    LinkStatus::parse(&text)
}
