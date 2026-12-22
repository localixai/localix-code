//! A local socket's room: how much one end may write before the other has read. macOS gives a
//! Unix socket 8 KiB, so a page of a chat's history crossed to the client next to it in dozens of
//! writes, each waiting for the client to be scheduled and read; Linux gives 208 KiB.

use std::io;
use std::os::fd::AsFd;

use rustix::net::sockopt;

/// Lets `socket` hold `bytes` each way before a write waits for the reader. The system takes
/// memory for what is held, never for the room.
///
/// # Errors
/// What the system said; the socket stays as it was.
pub fn give_room(socket: &impl AsFd, bytes: usize) -> io::Result<()> {
    sockopt::set_socket_send_buffer_size(socket, bytes)?;
    sockopt::set_socket_recv_buffer_size(socket, bytes)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::io::{ErrorKind, Write as _};
    use std::os::unix::net::UnixStream;

    use super::give_room;

    /// How much a socket takes with nobody reading.
    fn held(socket: &mut UnixStream) -> usize {
        socket.set_nonblocking(true).unwrap();
        let piece = [0_u8; 4096];
        let mut taken = 0;
        loop {
            match socket.write(&piece) {
                Ok(bytes) => taken += bytes,
                Err(error) => {
                    assert_eq!(error.kind(), ErrorKind::WouldBlock);
                    return taken;
                }
            }
        }
    }

    #[test]
    fn a_socket_given_room_takes_that_much_with_nobody_reading() {
        const ROOM: usize = 128 * 1024;
        let (mut socket, _reader) = UnixStream::pair().unwrap();
        give_room(&socket, ROOM).unwrap();
        let taken = held(&mut socket);
        assert!(taken >= ROOM, "{taken} bytes taken");
    }
}
