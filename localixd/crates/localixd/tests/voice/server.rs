//! The files' server, on this machine: each path its bytes, a pack's half held back while the test
//! says so, or a byte of it wrong.

use std::collections::BTreeMap;
use std::sync::Arc;

use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::watch;

/// What the pack is once unpacked.
pub(crate) const PACK: &[u8] = b"what the program opens for English and Russian";
/// Where the pack is.
pub(crate) const PACK_PATH: &str = "/en-ru.tzf.gz";

#[derive(Debug, Clone, Copy, Default)]
struct Mood {
    held: bool,
    damaged: bool,
}

pub(crate) struct Server {
    pub(crate) base: String,
    mood: watch::Sender<Mood>,
    asked: watch::Sender<Vec<String>>,
}

impl Server {
    pub(crate) async fn start(routes: BTreeMap<String, Vec<u8>>) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let (mood, moods) = watch::channel(Mood::default());
        let routes = Arc::new(routes);
        let asked = watch::Sender::new(Vec::new());
        let paths = asked.clone();
        tokio::spawn(async move {
            while let Ok((socket, _)) = listener.accept().await {
                // One that goes away before its answer is whole is what a case is about.
                let answers = answer(socket, Arc::clone(&routes), moods.clone(), paths.clone());
                tokio::spawn(answers);
            }
        });
        Self { base, mood, asked }
    }

    /// The paths that were asked for, in order.
    pub(crate) fn asked(&self) -> Vec<String> {
        self.asked.borrow().clone()
    }

    /// Whether the second half of the pack is kept back.
    pub(crate) fn hold(&self, held: bool) {
        self.mood.send_modify(|mood| mood.held = held);
    }

    /// Whether a byte of the pack is another.
    pub(crate) fn damage(&self, damaged: bool) {
        self.mood.send_modify(|mood| mood.damaged = damaged);
    }
}

async fn answer(
    mut socket: TcpStream,
    routes: Arc<BTreeMap<String, Vec<u8>>>,
    mut moods: watch::Receiver<Mood>,
    paths: watch::Sender<Vec<String>>,
) -> std::io::Result<()> {
    let mut request = Vec::new();
    while !request.windows(4).any(|window| window == b"\r\n\r\n") {
        if socket.read_buf(&mut request).await? == 0 {
            return Ok(());
        }
    }
    let line = String::from_utf8_lossy(&request).into_owned();
    let path = line.split(' ').nth(1).unwrap_or("/").to_owned();
    paths.send_modify(|paths| paths.push(path.clone()));
    let Some(mut body) = routes.get(&path).cloned() else {
        return (socket.write_all(b"HTTP/1.1 404 X\r\ncontent-length: 0\r\n\r\n")).await;
    };
    let ours = path == PACK_PATH;
    if ours && moods.borrow().damaged {
        *body.last_mut().unwrap() ^= 1;
    }
    let head = "HTTP/1.1 200 X\r\nconnection: close\r\ncontent-length";
    let head = format!("{head}: {}\r\n\r\n", body.len());
    socket.write_all(head.as_bytes()).await?;
    let (first, second) = body.split_at(body.len() / 2);
    socket.write_all(first).await?;
    if ours {
        drop(moods.wait_for(|mood| !mood.held).await);
    }
    socket.write_all(second).await?;
    socket.shutdown().await
}
