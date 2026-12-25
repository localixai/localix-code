//! A server of the tests' own, on a loopback port: each connection is given the next of the answers
//! written for it, byte for byte, and closed, so a test says exactly where a download breaks. With
//! the answers go a scratch folder and the pin of what is served.

use std::borrow::Cow;
use std::fs;
use std::io::{self, Read as _, Write as _};
use std::net::{Ipv4Addr, TcpListener};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::thread::{self, JoinHandle};

use sha2::{Digest as _, Sha256};

use crate::Download;

static NEXT: AtomicU32 = AtomicU32::new(0);

/// The server and the folder of one test.
pub(crate) struct Served {
    port: u16,
    folder: PathBuf,
    asked: JoinHandle<io::Result<Vec<String>>>,
}

/// An answer that says `length` bytes come and brings `body`.
fn answer(status: &str, length: usize, body: &[u8]) -> Vec<u8> {
    let head =
        format!("HTTP/1.1 {status}\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n");
    [head.as_bytes(), body].concat()
}

/// The whole of `body`, as a server that knows no ranges gives it too.
pub(crate) fn whole(body: &[u8]) -> Vec<u8> {
    answer("200 OK", body.len(), body)
}

/// `body` promised whole and broken off after `after` bytes.
pub(crate) fn broken(body: &[u8], after: usize) -> Vec<u8> {
    answer("200 OK", body.len(), &body[..after])
}

/// `body` from its byte `from` on.
pub(crate) fn rest(body: &[u8], from: usize) -> Vec<u8> {
    answer("206 Partial Content", body.len() - from, &body[from..])
}

/// No file, with `status`.
pub(crate) fn no(status: &str) -> Vec<u8> {
    answer(status, 0, b"")
}

impl Served {
    /// A server that gives `answers`, one a connection, then listens no more. An empty one closes the
    /// connection unanswered.
    pub(crate) fn new(answers: Vec<Vec<u8>>) -> io::Result<Self> {
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let folder = std::env::temp_dir().join(format!("lx-update-{}-{n}", std::process::id()));
        drop(fs::remove_dir_all(&folder));
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
        let port = listener.local_addr()?.port();
        let asked = thread::spawn(move || {
            let mut asked = Vec::new();
            for answer in answers {
                let (mut stream, _) = listener.accept()?;
                let mut head = Vec::new();
                let mut byte = [0u8; 1];
                while !head.ends_with(b"\r\n\r\n") && stream.read(&mut byte)? > 0 {
                    head.push(byte[0]);
                }
                asked.push(String::from_utf8_lossy(&head).to_lowercase());
                stream.write_all(&answer)?;
            }
            Ok(asked)
        });
        Ok(Self {
            port,
            folder,
            asked,
        })
    }

    /// The test's folder, not made yet.
    pub(crate) fn folder(&self) -> &Path {
        &self.folder
    }

    /// The pin of `body`, served here as `thing.bin`.
    pub(crate) fn pin(&self, body: &[u8]) -> Download {
        let digest = Sha256::digest(body);
        Download {
            version: Cow::Borrowed("1"),
            url: Cow::Owned(format!("http://127.0.0.1:{}/thing.bin", self.port)),
            sha256: Cow::Owned(digest.iter().map(|byte| format!("{byte:02x}")).collect()),
            size: body.len() as u64,
        }
    }

    /// Takes the folder away and gives each request's head, in lower case, once every answer was given.
    pub(crate) fn end(self) -> io::Result<Vec<String>> {
        drop(fs::remove_dir_all(&self.folder));
        self.asked
            .join()
            .map_err(|_| io::Error::other("the server broke"))?
    }
}
