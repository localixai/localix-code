//! The door of the window's MCP server: the protocol's Streamable HTTP, JSON answers only. It
//! listens on 127.0.0.1 at a port the system picks and answers only a POST to `/mcp` that
//! carries a granted token as `Authorization: Bearer`; a request with an `Origin` header, which
//! only a web page sends, is refused, so no site the person visits reaches the window. A
//! notification gets 202 and no body, a request its answer. Each connection is answered on a
//! thread of its own, a tool call there for as long as it takes; a connection may carry one
//! request after another.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::Duration;

use serde_json::Value;

use super::{Grants, Toolbox, protocol};

/// A body bigger than this is refused: tool arguments are small.
const MAX_BODY: usize = 1 << 20;
/// A head longer than this is refused.
const MAX_HEAD: usize = 16 << 10;
/// Connections answered at once; one more is refused with 503.
const AT_ONCE: usize = 32;
/// How long a connection may be silent before a request, or while sending one.
const IDLE: Duration = Duration::from_secs(60);

/// The server, listening: its address, and its end when dropped.
pub struct Door {
    url: String,
    stop: Arc<AtomicBool>,
    port: u16,
}

impl Door {
    /// Where hosts reach it: `http://127.0.0.1:<port>/mcp`.
    pub fn url(&self) -> &str {
        &self.url
    }
}

impl Drop for Door {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        // The accepting thread wakes on a connection and sees it is to stop.
        let _ = TcpStream::connect(("127.0.0.1", self.port));
    }
}

/// The server opened over `tools`, for the holders of `grants`.
pub fn open(tools: Arc<dyn Toolbox>, grants: Arc<Grants>) -> std::io::Result<Door> {
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    let port = listener.local_addr()?.port();
    let stop = Arc::new(AtomicBool::new(false));
    let stopped = Arc::clone(&stop);
    std::thread::Builder::new()
        .name("agent-door".into())
        .spawn(move || accept(&listener, &tools, &grants, &stopped))?;
    Ok(Door {
        url: format!("http://127.0.0.1:{port}/mcp"),
        stop,
        port,
    })
}

fn accept(
    listener: &TcpListener,
    tools: &Arc<dyn Toolbox>,
    grants: &Arc<Grants>,
    stop: &AtomicBool,
) {
    let open = Arc::new(AtomicUsize::new(0));
    for stream in listener.incoming() {
        if stop.load(Ordering::SeqCst) {
            return;
        }
        let Ok(mut stream) = stream else { continue };
        if open.fetch_add(1, Ordering::SeqCst) >= AT_ONCE {
            open.fetch_sub(1, Ordering::SeqCst);
            let _ = reply(&mut stream, 503, None);
            continue;
        }
        let (tools, grants, count) = (Arc::clone(tools), Arc::clone(grants), Arc::clone(&open));
        let spawned = std::thread::Builder::new()
            .name("agent-call".into())
            .spawn(move || {
                serve(stream, tools.as_ref(), &grants);
                count.fetch_sub(1, Ordering::SeqCst);
            });
        if spawned.is_err() {
            open.fetch_sub(1, Ordering::SeqCst);
        }
    }
}

/// The requests of one connection answered, until it closes or one cannot be read.
fn serve(stream: TcpStream, tools: &dyn Toolbox, grants: &Grants) {
    let _ = stream.set_read_timeout(Some(IDLE));
    let Ok(mut writer) = stream.try_clone() else {
        return;
    };
    let mut reader = BufReader::new(stream);
    while let Some(request) = read(&mut reader) {
        let (status, body, last) = match request {
            Ok(request) => {
                let (status, body) = answered(&request, tools, grants);
                (status, body, request.last)
            }
            Err(status) => (status, None, true),
        };
        let keep = (status < 400 || status == 401) && !last;
        if reply(&mut writer, status, body.as_ref()).is_err() || !keep {
            break;
        }
    }
    let _ = writer.shutdown(Shutdown::Both);
}

/// What a request said that matters here.
struct Request {
    method: String,
    path: String,
    origin: bool,
    token: Option<String>,
    /// The client said the connection ends with this request (`Connection: close`, or HTTP/1.0).
    last: bool,
    body: Vec<u8>,
}

/// The status and body of the answer to `request`.
fn answered(request: &Request, tools: &dyn Toolbox, grants: &Grants) -> (u16, Option<Value>) {
    if request.path.split('?').next() != Some("/mcp") {
        return (404, None);
    }
    if request.method != "POST" {
        return (405, None);
    }
    if request.origin {
        return (403, None);
    }
    let Some(grant) = request
        .token
        .as_deref()
        .and_then(|token| grants.find(token))
    else {
        return (401, None);
    };
    let Ok(message) = serde_json::from_slice::<Value>(&request.body) else {
        let error = serde_json::json!({"code": -32700, "message": "not JSON"});
        return (
            400,
            Some(serde_json::json!({"jsonrpc": "2.0", "id": null, "error": error})),
        );
    };
    match protocol::answer(tools, &grant, &message) {
        Some(answer) => (200, Some(answer)),
        None => (202, None),
    }
}

/// The next request on the connection: none when it closed, else the request or the status that
/// refuses it.
fn read(reader: &mut BufReader<TcpStream>) -> Option<Result<Request, u16>> {
    let mut head = Vec::new();
    loop {
        let mut line = Vec::new();
        let read = reader
            .by_ref()
            .take(MAX_HEAD as u64)
            .read_until(b'\n', &mut line)
            .ok()?;
        if read == 0 {
            return None;
        }
        if line == b"\r\n" || line == b"\n" {
            break;
        }
        head.extend_from_slice(&line);
        if head.len() > MAX_HEAD {
            return Some(Err(431));
        }
    }
    let head = String::from_utf8_lossy(&head);
    let mut lines = head.lines();
    let mut words = lines.next().unwrap_or_default().split(' ');
    let (method, path) = (
        words.next().unwrap_or_default(),
        words.next().unwrap_or_default(),
    );
    let mut request = Request {
        method: method.to_string(),
        path: path.to_string(),
        origin: false,
        token: None,
        last: words.next() == Some("HTTP/1.0"),
        body: Vec::new(),
    };
    let mut length = 0usize;
    for line in lines {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        let value = value.trim();
        match name.trim().to_ascii_lowercase().as_str() {
            "origin" => request.origin = true,
            "connection" => request.last = value.eq_ignore_ascii_case("close"),
            "authorization" => request.token = value.strip_prefix("Bearer ").map(str::to_string),
            "content-length" => match value.parse() {
                Ok(given) => length = given,
                Err(_) => return Some(Err(400)),
            },
            "transfer-encoding" => return Some(Err(411)),
            _ => {}
        }
    }
    if length > MAX_BODY {
        return Some(Err(413));
    }
    request.body = vec![0; length];
    reader.read_exact(&mut request.body).ok()?;
    Some(Ok(request))
}

/// The answer written: its status, and its body as JSON when it has one.
fn reply(stream: &mut TcpStream, status: u16, body: Option<&Value>) -> std::io::Result<()> {
    let reason = match status {
        200 => "OK",
        202 => "Accepted",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        411 => "Length Required",
        413 => "Content Too Large",
        431 => "Request Header Fields Too Large",
        _ => "Service Unavailable",
    };
    let body = body.map(Value::to_string).unwrap_or_default();
    let kind = match body.is_empty() {
        true => String::new(),
        false => "Content-Type: application/json\r\n".into(),
    };
    let allow = match status {
        405 => "Allow: POST\r\n",
        _ => "",
    };
    let head = format!(
        "HTTP/1.1 {status} {reason}\r\n{kind}{allow}Content-Length: {}\r\n\r\n",
        body.len()
    );
    let _ = stream.set_write_timeout(Some(IDLE));
    stream.write_all(head.as_bytes())?;
    stream.write_all(body.as_bytes())?;
    stream.flush()
}

#[cfg(test)]
#[path = "http_tests.rs"]
mod tests;
