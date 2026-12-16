//! What a person does away from the daemon while a harness signs in in a terminal: reads the
//! link the sign-in's program shows (its loopback port), and opens it, as a browser returning
//! from a provider's page does, or as a provider's page approving a device code does. With the
//! test kit's sign-in programs (`localixd_testkit::agent::login`), whose links are this machine's
//! loopback alone.

use std::io::{Read as _, Write as _};
use std::net::TcpStream;
use std::time::Duration;

use crate::Failure;

/// The port of the first `http://127.0.0.1:<port>` link in `text`.
#[must_use]
pub fn port_in(text: &str) -> Option<u16> {
    let (_, after) = text.split_once("http://127.0.0.1:")?;
    let digits: String = after.chars().take_while(char::is_ascii_digit).collect();
    digits.parse().ok()
}

/// Opens `path` on this machine's `port` as a browser does: the status line answered.
///
/// # Errors
/// The port could not be reached, or answered nothing.
pub fn visit(port: u16, path: &str) -> Result<String, Failure> {
    let failed = |error: std::io::Error| Failure(format!("127.0.0.1:{port}{path}: {error}"));
    let mut stream = TcpStream::connect(("127.0.0.1", port)).map_err(failed)?;
    stream
        .set_read_timeout(Some(Duration::from_secs(20)))
        .map_err(failed)?;
    let request =
        format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n");
    stream.write_all(request.as_bytes()).map_err(failed)?;
    let mut answer = String::new();
    stream.read_to_string(&mut answer).map_err(failed)?;
    answer
        .lines()
        .next()
        .map(str::to_owned)
        .ok_or_else(|| Failure(format!("127.0.0.1:{port}{path}: no answer")))
}
