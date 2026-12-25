//! A download's one try against a server that breaks, refuses and lies: what is kept, what is asked
//! for again and which fault each is.

use std::fs;
use std::io;

use super::*;
use crate::served::{Served, broken, no, rest, whole};

const BODY: &[u8] = b"a system for a phone, packed";

/// One try of `body`'s pin.
fn tried(served: &Served, body: &[u8]) -> Result<PathBuf, Fault> {
    fetch(&served.pin(body), served.folder(), SILENCE, &mut |_, _| {
        Ok(())
    })
}

fn part(served: &Served) -> PathBuf {
    served.folder().join("thing.bin.part")
}

#[test]
fn a_file_is_named_only_when_its_digest_is_the_pinned_one() -> io::Result<()> {
    let other = vec![b'x'; BODY.len()];
    let served = Served::new(vec![whole(&other), whole(BODY)])?;
    assert!(matches!(tried(&served, BODY), Err(Fault::Differs(_))));
    assert!(!part(&served).exists(), "what did not match is not kept");
    let kept = tried(&served, BODY)?;
    assert_eq!(fs::read(&kept)?, BODY);
    assert_eq!(kept.file_name(), Some("thing.bin".as_ref()));
    served.end().map(drop)
}

#[test]
fn a_kept_file_is_taken_only_while_its_digest_is_the_pinned_one() -> io::Result<()> {
    let served = Served::new(Vec::new())?;
    let (pin, folder) = (served.pin(BODY), served.folder());
    fs::create_dir_all(folder)?;
    assert_eq!(kept(&pin, folder)?, None);
    let file = folder.join("thing.bin");
    fs::write(&file, BODY)?;
    assert_eq!(kept(&pin, folder)?, Some(file.clone()));
    assert_eq!(held(&pin, folder), pin.size);
    // The same name kept for an earlier pin: removed, to be fetched anew.
    fs::write(&file, b"old")?;
    assert_eq!(kept(&pin, folder)?, None);
    assert!(!file.exists());
    served.end().map(drop)
}

#[test]
fn a_download_that_broke_goes_on_from_where_it_stopped() -> io::Result<()> {
    let served = Served::new(vec![broken(BODY, 10), rest(BODY, 10)])?;
    assert!(matches!(tried(&served, BODY), Err(Fault::Offline(_))));
    assert_eq!(held(&served.pin(BODY), served.folder()), 10);
    let mut told = Vec::new();
    let kept = fetch(
        &served.pin(BODY),
        served.folder(),
        SILENCE,
        &mut |have, of| {
            told.push((have, of));
            Ok(())
        },
    )?;
    assert_eq!(fs::read(kept)?, BODY);
    let size = BODY.len() as u64;
    assert!(told.iter().all(|&(have, of)| have > 10 && of == size));
    let asked = served.end()?;
    assert!(!asked[0].contains("range:"), "{}", asked[0]);
    assert!(asked[1].contains("range: bytes=10-"), "{}", asked[1]);
    Ok(())
}

#[test]
fn a_server_that_knows_no_ranges_gives_the_whole_anew() -> io::Result<()> {
    let served = Served::new(vec![broken(BODY, 10), whole(BODY)])?;
    assert!(tried(&served, BODY).is_err());
    assert_eq!(fs::read(tried(&served, BODY)?)?, BODY);
    assert!(served.end()?[1].contains("range: bytes=10-"));
    Ok(())
}

#[test]
fn a_file_of_another_size_than_said_is_refused_and_not_kept() -> io::Result<()> {
    let unsaid = |body: &[u8]| [b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n", body].concat();
    let long = [BODY, b"!"].concat();
    let served = Served::new(vec![whole(&long), unsaid(&long), whole(&BODY[..5])])?;
    for size in ["larger", "larger", "smaller"] {
        match tried(&served, BODY) {
            Err(Fault::Differs(why)) => assert!(why.contains(size), "{why}"),
            other => return Err(io::Error::other(format!("{other:?}"))),
        }
        assert!(!part(&served).exists());
    }
    served.end().map(drop)
}

#[test]
fn a_part_longer_than_the_servers_file_is_let_go() -> io::Result<()> {
    let served = Served::new(vec![broken(BODY, 10), no("416 Range Not Satisfiable")])?;
    assert!(tried(&served, BODY).is_err());
    assert!(matches!(tried(&served, BODY), Err(Fault::Differs(_))));
    assert!(!part(&served).exists());
    served.end().map(drop)
}

#[test]
fn a_status_says_whether_another_try_may_do() -> io::Result<()> {
    let served = Served::new(vec![no("404 Not Found"), no("503 Busy"), no("429 Slow")])?;
    assert!(matches!(
        tried(&served, BODY),
        Err(Fault::Refused(404, file)) if file == "thing.bin"
    ));
    assert!(matches!(tried(&served, BODY), Err(Fault::Offline(_))));
    assert!(matches!(tried(&served, BODY), Err(Fault::Offline(_))));
    served.end().map(drop)
}

#[test]
fn who_listens_ends_it_with_nothing_written_after() -> io::Result<()> {
    let served = Served::new(vec![whole(BODY)])?;
    let end = fetch(&served.pin(BODY), served.folder(), SILENCE, &mut |_, _| {
        Err(io::ErrorKind::Interrupted.into())
    });
    assert!(matches!(end, Err(Fault::Ended(_))));
    assert_eq!(fs::read(part(&served))?, b"");
    served.end().map(drop)
}

#[test]
fn per_mille_is_bounded_and_whole() {
    assert_eq!(per_mille(0, 0), 0);
    assert_eq!(per_mille(5, 10), 500);
    assert_eq!(per_mille(15, 10), 1000);
    assert_eq!(per_mille(u64::MAX, u64::MAX), 1000);
}
