//! A download that waits: what it waits out, what it gives up on, and that who listens is heard while
//! nothing comes.

use std::fs;
use std::io;
use std::net::TcpListener;
use std::time::{Duration, Instant};

use super::*;
use crate::served::{Served, broken, no, rest, whole};

const BODY: &[u8] = b"a system for a phone, packed";

/// The waits of a phone, a hundred times shorter.
const QUICK: Pace = Pace {
    tick: Duration::from_millis(5),
    first: Duration::from_millis(10),
    most: Duration::from_millis(40),
    silence: Duration::from_secs(30),
    waits: true,
};

/// Fetches `BODY` to its end, with each thing told once in its order.
fn fetched(served: &Served) -> (Result<PathBuf, Fault>, Vec<Now>) {
    let mut told = Vec::new();
    let end = fetch(&served.pin(BODY), served.folder(), &QUICK, &mut |now| {
        told.push(now);
        Ok(())
    });
    told.dedup();
    (end, told)
}

#[test]
fn it_waits_for_the_internet_and_goes_on_by_itself() -> io::Result<()> {
    let served = Served::new(vec![
        broken(BODY, 10),
        Vec::new(),
        no("502 Bad Gateway"),
        rest(BODY, 10),
    ])?;
    let (end, told) = fetched(&served);
    assert_eq!(fs::read(end?)?, BODY);
    let of = BODY.len() as u64;
    let coming = |have| Now::Coming { have, of };
    assert_eq!(told, [coming(0), coming(10), Now::Waiting, coming(of)]);
    assert!(served.end()?[3].contains("range: bytes=10-"));
    Ok(())
}

#[test]
fn a_wrong_file_is_fetched_anew_once_and_refused_when_it_comes_again() -> io::Result<()> {
    let wrong = vec![b'x'; BODY.len()];
    let mended = Served::new(vec![whole(&wrong), whole(BODY)])?;
    assert_eq!(fs::read(fetched(&mended).0?)?, BODY);
    mended.end()?;
    let served = Served::new(vec![whole(&wrong), Vec::new(), whole(&wrong)])?;
    assert!(matches!(fetched(&served).0, Err(Fault::Differs(_))));
    served.end().map(drop)
}

#[test]
fn what_waiting_does_not_mend_ends_it_at_once() -> io::Result<()> {
    let served = Served::new(vec![no("404 Not Found")])?;
    let (end, told) = fetched(&served);
    assert!(matches!(end, Err(Fault::Refused(404, _))));
    assert!(!told.contains(&Now::Waiting));
    served.end().map(drop)
}

#[test]
fn who_listens_ends_it_while_the_network_is_silent() -> io::Result<()> {
    // It takes the connection and never answers.
    let silent = TcpListener::bind("127.0.0.1:0")?;
    let served = Served::new(Vec::new())?;
    let mut pin = served.pin(BODY);
    pin.url = format!("http://{}/thing.bin", silent.local_addr()?).into();
    let begun = Instant::now();
    let mut words = 0;
    let end = fetch(&pin, served.folder(), &QUICK, &mut |_| {
        words += 1;
        if words > 3 {
            Err(io::ErrorKind::Interrupted.into())
        } else {
            Ok(())
        }
    });
    assert!(matches!(end, Err(Fault::Ended(_))));
    assert!(begun.elapsed() < Duration::from_secs(5));
    served.end().map(drop)
}

#[test]
fn one_try_ends_with_the_network_and_the_next_goes_on_from_there() -> io::Result<()> {
    let served = Served::new(vec![broken(BODY, 10), rest(BODY, 10)])?;
    let mut told = Vec::new();
    let mut once = || {
        fetch(
            &served.pin(BODY),
            served.folder(),
            &Pace::once(),
            &mut |now| {
                told.push(now);
                Ok(())
            },
        )
    };
    assert!(matches!(once(), Err(Fault::Offline(_))));
    assert_eq!(fs::read(once()?)?, BODY);
    assert!(!told.contains(&Now::Waiting));
    assert!(served.end()?[1].contains("range: bytes=10-"));
    Ok(())
}

#[test]
fn one_try_ends_by_itself_when_the_network_is_silent() -> io::Result<()> {
    let silent = TcpListener::bind("127.0.0.1:0")?;
    let served = Served::new(Vec::new())?;
    let mut pin = served.pin(BODY);
    pin.url = format!("http://{}/thing.bin", silent.local_addr()?).into();
    let pace = Pace {
        silence: Duration::from_millis(50),
        ..Pace::once()
    };
    let begun = Instant::now();
    let end = fetch(&pin, served.folder(), &pace, &mut |_| Ok(()));
    assert!(matches!(end, Err(Fault::Offline(_))));
    assert!(begun.elapsed() < Duration::from_secs(5));
    served.end().map(drop)
}
