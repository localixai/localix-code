//! The local endpoint on Unix: a socket file (`AF_UNIX`), made 0600 once bound so connecting is
//! being its owner (the device `local`, S1, S4). Its path is bounded by macOS's `sun_path`, the
//! shorter of the two systems'.

use std::fs::FileType;
use std::io;
use std::os::unix::fs::{FileTypeExt as _, PermissionsExt as _};
use std::path::Path;

use tokio::net::{UnixListener, UnixStream};

use super::Endpoint;

/// One connection to the daemon's socket.
pub type Stream = UnixStream;

/// How much a connection holds each way before a write waits for its reader: an update or a page
/// of a chat's history whole, most times.
const ROOM: usize = 256 * 1024;

/// `stream` with [`ROOM`]; one the system gave less is served as well, only slower.
fn roomy(stream: UnixStream) -> UnixStream {
    let _as_given = localixd_os::sockets::give_room(&stream, ROOM);
    stream
}

/// The Unix endpoint ([`Endpoint`]).
#[derive(Debug, Clone, Copy)]
pub(crate) struct Unix;

impl Endpoint for Unix {
    type Listener = UnixListener;
    type Stream = UnixStream;

    const MOST_PATH_BYTES: usize = 103;

    fn is_endpoint(_path: &Path, kind: FileType) -> bool {
        kind.is_socket()
    }

    fn bind(path: &Path) -> io::Result<UnixListener> {
        let listener = UnixListener::bind(path)?;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))?;
        Ok(listener)
    }

    async fn accept(listener: &UnixListener) -> io::Result<UnixStream> {
        listener.accept().await.map(|(stream, _)| roomy(stream))
    }

    async fn dial(path: &Path) -> io::Result<UnixStream> {
        UnixStream::connect(path).await.map(roomy)
    }
}
