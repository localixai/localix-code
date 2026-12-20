//! The terminal's lane (LXD-048): a call that finds the control channel full waits, typing in
//! order and only the newest size, and goes on once the channel has room; nothing is dropped and
//! the shell never waits on the terminal.

#![allow(clippy::unwrap_used, reason = "test code")]

use super::*;

fn size(cols: u16) -> Size {
    Size {
        cols,
        rows: 24,
        cell_width: 0,
        cell_height: 0,
    }
}

/// A link with one terminal whose channel holds `room` calls, and that channel's other end.
fn link(room: usize) -> (TerminalsLink, TerminalId, mpsc::Receiver<Control>) {
    let (mailbox, _mail) = mpsc::channel(1);
    let mut link = TerminalsLink::new(mailbox, Logger::from_env(Some("off")));
    let id = TerminalId::new("t1".to_owned());
    let (sender, control) = mpsc::channel(room);
    link.open.insert(id.clone(), sender);
    (link, id, control)
}

fn typed(control: Option<Control>) -> Vec<u8> {
    match control {
        Some(Control::Input(bytes)) => bytes,
        other => panic!("not typing: {other:?}"),
    }
}

#[tokio::test]
async fn a_full_channel_keeps_typing_in_order_and_the_newest_size() {
    let (mut link, id, mut control) = link(1);
    link.send(&id, Control::Input(b"a".to_vec()));
    link.send(&id, Control::Input(b"b".to_vec()));
    link.send(&id, Control::Resize(size(80)));
    link.send(&id, Control::Input(b"c".to_vec()));
    link.send(&id, Control::Resize(size(100)));
    assert_eq!(typed(control.recv().await), b"a");
    link.flush().await;
    assert_eq!(typed(control.recv().await), b"bc");
    link.flush().await;
    match control.recv().await {
        Some(Control::Resize(newest)) => assert_eq!(newest, size(100)),
        other => panic!("not the newest size: {other:?}"),
    }
    assert!(link.waiting.is_empty(), "nothing waits once all went on");
}

#[tokio::test]
async fn nothing_waiting_leaves_flush_pending() {
    let (mut link, _id, _control) = link(1);
    let flushed = tokio::time::timeout(std::time::Duration::from_millis(10), link.flush()).await;
    assert!(flushed.is_err(), "flush returned with nothing to send");
}

#[tokio::test]
async fn a_closed_terminal_lets_go_of_what_waited() {
    let (mut link, id, _control) = link(1);
    link.send(&id, Control::Input(b"a".to_vec()));
    link.send(&id, Control::Input(b"b".to_vec()));
    link.call(&mut JoinSet::new(), TerminalCall::Close(id));
    assert!(link.waiting.is_empty());
}
