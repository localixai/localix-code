//! A device's screen on this machine: a port of the loopback opened for one view, under a name
//! nobody can guess (any program of the machine can reach the port, only the client that asked
//! knows the name), taken once within [`TAKEN_WITHIN`] or closed. Its one connection is a WebSocket
//! whose binary frames are the bytes of `twin view` as they come, both ways: the client's decoder
//! reads them itself, off its page's own thread, and nothing on the way opens a picture. The view
//! ends with the connection, and the connection with the view, closed `4502` with why when nothing
//! was shown.

use std::time::Duration;

use localixd_contracts::ext::screens::ScreenId;
use localixd_contracts::wire::base64::encode_url;
use localixd_transport::{
    Request, Response, StreamFrames, StreamSender, StreamSocket, Tcp, read_request,
};
use sha2::{Digest as _, Sha256};
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::TcpStream;
use tokio::process::{ChildStdin, ChildStdout};

use super::{Twin, View, why_ended};

/// How long the port waits for its connection.
const TAKEN_WITHIN: Duration = Duration::from_secs(10);
/// How long one caller's request may take: one that says nothing keeps the next waiting so long.
const REQUEST_WITHIN: Duration = Duration::from_secs(1);
/// The subprotocol a client offers.
const PROTOCOL: &str = "localix-screen.v1";
/// The largest frame a client may send: what a person does is small, a long text comes in parts.
const FRAME_BYTES: usize = 64 * 1024;
/// The most read from the screen at once: what a pipe holds.
const CHUNK: usize = 64 * 1024;
/// The close code of a view that never showed anything; its reason says why.
const NOT_SHOWN: u16 = 4502;
/// The longest reason a close frame carries.
const REASON_BYTES: usize = 120;

/// An open port and the name it is taken by.
#[derive(Debug)]
pub struct Door {
    listener: Tcp,
    port: u16,
    name: String,
}

impl Door {
    /// Opens a port of the loopback.
    ///
    /// # Errors
    /// Why none could be opened.
    pub async fn open() -> Result<Self, String> {
        let mut bytes = [0_u8; 32];
        localixd_e2e::random(&mut bytes).map_err(|error| error.to_string())?;
        let listener = Tcp::bind("127.0.0.1", 0)
            .await
            .map_err(|error| error.to_string())?;
        let port = listener.port().map_err(|error| error.to_string())?;
        let name = encode_url(&bytes);
        Ok(Self {
            listener,
            port,
            name,
        })
    }

    /// The address its one client opens.
    #[must_use]
    pub fn url(&self) -> String {
        format!("ws://127.0.0.1:{}/{}", self.port, self.name)
    }

    /// Waits for the client, then carries the screen of `id` until either ends: why nothing was
    /// shown, where nothing was.
    pub async fn serve(self, twin: &Twin, id: &ScreenId) -> Option<String> {
        let taken = tokio::time::timeout(TAKEN_WITHIN, self.taken()).await;
        // The port closes here: nobody else is let in.
        drop(self);
        let Ok(Some(socket)) = taken else {
            return Some("nobody came for the screen".to_owned());
        };
        let (mut sender, frames) = socket.split();
        let why = match twin.view(id).await {
            Ok(view) => carry(view, &mut sender, frames).await,
            Err(why) => Some(why),
        };
        match &why {
            None => sender.close(1000, "").await,
            Some(why) => sender.close(NOT_SHOWN, short(why)).await,
        }
        why
    }

    /// The connection of whoever knows the name; none when the port failed.
    async fn taken(&self) -> Option<StreamSocket> {
        loop {
            let (stream, _peer) = self.listener.accept().await.ok()?;
            let let_in = tokio::time::timeout(REQUEST_WITHIN, self.let_in(stream)).await;
            if let Ok(Some(socket)) = let_in {
                return Some(socket);
            }
        }
    }

    async fn let_in(&self, stream: TcpStream) -> Option<StreamSocket> {
        let request: Request<TcpStream> = read_request(stream).await.ok()?;
        let head = request.head();
        // Compared by their hashes, so how long it takes says nothing of the name.
        let hash = |name: &str| Sha256::digest(name.as_bytes());
        let named =
            (head.path().strip_prefix('/')).is_some_and(|name| hash(name) == hash(&self.name));
        let speaks = (head.header("sec-websocket-protocol"))
            .is_some_and(|offered| offered.split(',').any(|one| one.trim() == PROTOCOL));
        if !(named && speaks && head.is_upgrade()) {
            drop(request.respond(&Response::text(404, "not found")).await);
            return None;
        }
        request.upgrade_stream(FRAME_BYTES, PROTOCOL).await.ok()
    }
}

/// Both ways until one ends: why nothing was shown, where nothing was.
async fn carry(view: View, sender: &mut StreamSender, frames: StreamFrames) -> Option<String> {
    let View {
        input,
        output,
        life,
    } = view;
    let shown = async {
        let shown = show(output, sender).await;
        // The program is over once its output is: its end says why.
        (shown, life.run(std::future::pending()).await.ok())
    };
    tokio::select! {
        (shown, finished) = shown => (!shown).then(|| why_ended(finished.as_ref())),
        () = tell(frames, input) => None,
    }
}

/// The screen's bytes to the client; whether there were any.
async fn show(mut output: ChildStdout, sender: &mut StreamSender) -> bool {
    let mut any = false;
    loop {
        let mut chunk = Vec::with_capacity(CHUNK);
        match output.read_buf(&mut chunk).await {
            Ok(read) if read > 0 => any = true,
            Ok(_) | Err(_) => return any,
        }
        if sender.send(chunk).await.is_err() {
            return any;
        }
    }
}

/// What the client does to the screen, until the client is gone.
async fn tell(mut frames: StreamFrames, mut input: ChildStdin) {
    while let Some(frame) = frames.next().await {
        if input.write_all(&frame).await.is_err() {
            // The program is ending; its output says so.
            std::future::pending::<()>().await;
        }
    }
}

/// `why`, no longer than a close frame carries, cut between characters.
fn short(why: &str) -> &str {
    let mut end = why.len().min(REASON_BYTES);
    while !why.is_char_boundary(end) {
        end -= 1;
    }
    why.get(..end).unwrap_or_default()
}
