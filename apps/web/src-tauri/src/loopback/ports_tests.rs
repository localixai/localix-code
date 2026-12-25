//! A listened port as the device's browser meets it, over real sockets.

use std::io::{Read as _, Write as _};
use std::net::{Ipv4Addr, Shutdown, TcpListener, TcpStream};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, channel};
use std::time::Duration;

use super::{Heard, Ports, Tell, WINDOW};

type Outcome = Result<(), Box<dyn std::error::Error>>;

const MAIN: &str = "main";
const KEY: &str = "studio:3000";
const SOON: Duration = Duration::from_secs(5);

/// A port free now.
fn free() -> std::io::Result<u16> {
    Ok(TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?
        .local_addr()?
        .port())
}

fn hearing() -> (Tell, Receiver<(u32, Heard)>) {
    let (say, heard) = channel();
    let tell: Tell = Arc::new(move |conn, what| {
        // A test that ended hears no more.
        drop(say.send((conn, what)));
    });
    (tell, heard)
}

#[test]
fn what_the_browser_sends_is_heard_and_what_is_written_reaches_it() -> Outcome {
    let (ports, port) = (Ports::new(), free()?);
    let (tell, heard) = hearing();
    assert_eq!(ports.listen(MAIN, KEY, port, tell)?, port);
    let mut browser = TcpStream::connect((Ipv4Addr::LOCALHOST, port))?;
    let (conn, first) = heard.recv_timeout(SOON)?;
    assert_eq!(first, Heard::Opened);
    browser.write_all(b"GET / HTTP/1.1\r\n\r\n")?;
    assert_eq!(
        heard.recv_timeout(SOON)?,
        (conn, Heard::Read(b"GET / HTTP/1.1\r\n\r\n".to_vec()))
    );
    // The browser stops sending; the answer still reaches it whole.
    browser.shutdown(Shutdown::Write)?;
    assert_eq!(heard.recv_timeout(SOON)?, (conn, Heard::Ended));
    ports.write(conn, b"HTTP/1.1 200 OK\r\n\r\nhello")?;
    ports.end(conn);
    let mut answer = String::new();
    browser.read_to_string(&mut answer)?;
    assert_eq!(answer, "HTTP/1.1 200 OK\r\n\r\nhello");
    ports.drop_conn(conn);
    assert_eq!(heard.recv_timeout(SOON)?, (conn, Heard::Gone));
    Ok(())
}

#[test]
fn a_number_taken_here_is_listened_for_on_another() -> Outcome {
    let taken = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    let port = taken.local_addr()?.port();
    let (tell, heard) = hearing();
    let ports = Ports::new();
    let at = ports.listen(MAIN, KEY, port, tell)?;
    assert_ne!(at, port);
    let _browser = TcpStream::connect((Ipv4Addr::LOCALHOST, at))?;
    assert_eq!(heard.recv_timeout(SOON)?.1, Heard::Opened);
    Ok(())
}

#[test]
fn no_more_than_the_window_is_read_until_the_page_sends_it_on() -> Outcome {
    let (ports, port) = (Ports::new(), free()?);
    let (tell, heard) = hearing();
    ports.listen(MAIN, KEY, port, tell)?;
    let mut browser = TcpStream::connect((Ipv4Addr::LOCALHOST, port))?;
    let (conn, _opened) = heard.recv_timeout(SOON)?;
    let whole = WINDOW * 4;
    let sending = std::thread::spawn(move || browser.write_all(&vec![7; whole]).map(|()| browser));
    let mut got = 0;
    while let Ok((_, Heard::Read(bytes))) = heard.recv_timeout(Duration::from_millis(400)) {
        got += bytes.len();
    }
    assert!(got >= WINDOW, "the window is used: {got}");
    assert!(got < WINDOW * 2, "and no more than it: {got}");
    let mut waits = got;
    while got < whole {
        ports.took(conn, waits);
        let (_, Heard::Read(bytes)) = heard.recv_timeout(SOON)? else {
            return Err("it ended before all was read".into());
        };
        waits = bytes.len();
        got += waits;
    }
    assert_eq!(got, whole);
    drop(sending.join().map_err(|_panic| "the sender panicked")??);
    Ok(())
}

#[test]
fn a_port_let_go_ends_its_connections_and_is_free_again() -> Outcome {
    let (ports, port) = (Ports::new(), free()?);
    let (tell, heard) = hearing();
    ports.listen(MAIN, KEY, port, tell)?;
    let mut browser = TcpStream::connect((Ipv4Addr::LOCALHOST, port))?;
    let (conn, _opened) = heard.recv_timeout(SOON)?;
    ports.stop(MAIN, KEY);
    assert_eq!(heard.recv_timeout(SOON)?, (conn, Heard::Gone));
    assert_eq!(browser.read(&mut [0; 8])?, 0);
    assert!(ports.write(conn, b"late").is_err());
    let (again, _heard) = hearing();
    assert_eq!(ports.listen(MAIN, KEY, port, again)?, port);
    Ok(())
}

#[test]
fn two_windows_with_a_film_each_keep_their_own_and_a_closed_one_takes_only_its() -> Outcome {
    let ports = Ports::new();
    let ((tell, heard), (other_tell, other_heard)) = (hearing(), hearing());
    let at = ports.listen(MAIN, "media-1", 0, tell)?;
    let other_at = ports.listen("w2", "media-1", 0, other_tell)?;
    assert_ne!(at, other_at);
    let mut player = TcpStream::connect((Ipv4Addr::LOCALHOST, at))?;
    let mut other = TcpStream::connect((Ipv4Addr::LOCALHOST, other_at))?;
    let (conn, _opened) = heard.recv_timeout(SOON)?;
    let (gone, _opened) = other_heard.recv_timeout(SOON)?;
    // The second window closes with its film open: nothing of it is left, and the first plays on.
    ports.forget("w2");
    assert_eq!(other_heard.recv_timeout(SOON)?, (gone, Heard::Gone));
    assert_eq!(other.read(&mut [0; 8])?, 0);
    assert!(TcpStream::connect((Ipv4Addr::LOCALHOST, other_at)).is_err());
    ports.write(conn, b"film")?;
    let mut got = [0; 4];
    player.read_exact(&mut got)?;
    assert_eq!(&got, b"film");
    Ok(())
}
