//! A [`Download`] fetched however long it takes: what waiting mends (no network, a connection that
//! broke, a server that cannot answer now) is waited out and the file goes on from where it stopped;
//! what waiting does not mend ends it. Where there is something else to go on with, it is tried once
//! instead ([`Pace::once`]). The file comes on a thread of its own, so who listens is heard
//! at every [`Pace::tick`] even while the network is silent, and may end it there.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::thread;
use std::time::{Duration, Instant};

use super::Download;
use super::fetch::{self, Fault, SILENCE, held};

/// Where a download is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Now {
    /// It comes: the bytes held, and the whole.
    Coming {
        /// The bytes held.
        have: u64,
        /// The bytes of the whole.
        of: u64,
    },
    /// The last try could not go on; the next one is waited for, or has brought nothing yet.
    Waiting,
}

/// How often it looks up and how long it waits.
#[derive(Debug, Clone, Copy)]
pub struct Pace {
    /// The most time between two words to who listens.
    pub tick: Duration,
    /// The wait before another try; doubled with each that brings nothing.
    pub first: Duration,
    /// The longest wait between two tries.
    pub most: Duration,
    /// How long the network may be silent before a try ends.
    pub silence: Duration,
    /// Whether what waiting mends is waited out; else it ends the download, what came of it kept.
    pub waits: bool,
}

impl Pace {
    /// One try, given up soon: for a file that can as well come another time.
    pub fn once() -> Self {
        Self {
            silence: Duration::from_secs(5),
            waits: false,
            ..Self::default()
        }
    }
}

impl Default for Pace {
    fn default() -> Self {
        Self {
            tick: Duration::from_millis(500),
            first: Duration::from_secs(1),
            most: Duration::from_secs(15),
            silence: SILENCE,
            waits: true,
        }
    }
}

/// Who listens, and what they are told until it changes.
struct Hearing<'a> {
    now: Now,
    heard: &'a mut dyn FnMut(Now) -> io::Result<()>,
}

impl Hearing<'_> {
    fn tell(&mut self) -> Result<(), Fault> {
        (self.heard)(self.now).map_err(Fault::Ended)
    }
}

/// Fetches `download` into `into`, telling `heard` where it is at least every [`Pace::tick`]; an error
/// it gives ends the download at once. A file that is not the one published is fetched anew once (what
/// was held may be of another), and is the fault when it comes again.
pub fn fetch(
    download: &Download,
    into: &Path,
    pace: &Pace,
    heard: &mut dyn FnMut(Now) -> io::Result<()>,
) -> Result<PathBuf, Fault> {
    let of = download.size;
    let have = held(download, into);
    let mut hearing = Hearing {
        now: Now::Coming { have, of },
        heard,
    };
    let mut wait = pace.first;
    let mut differed = false;
    loop {
        let mut came = false;
        match once(download, into, pace, &mut hearing, &mut came) {
            Err(Fault::Offline(_)) if pace.waits => {
                if came {
                    wait = pace.first;
                }
                hearing.now = Now::Waiting;
                pause(wait, pace.tick, &mut hearing)?;
                wait = (wait * 2).min(pace.most);
            }
            Err(Fault::Differs(_)) if !differed => {
                differed = true;
                hearing.now = Now::Coming { have: 0, of };
            }
            end => return end,
        }
    }
}

/// What the thread of a try says.
enum Word {
    Seen(u64, u64),
    End(Result<PathBuf, Fault>),
}

/// One try, on a thread of its own; `came` once any of the file did. A try left by who listens ends by
/// itself, writing nothing more: at its next word nobody hears it.
fn once(
    download: &Download,
    into: &Path,
    pace: &Pace,
    hearing: &mut Hearing<'_>,
    came: &mut bool,
) -> Result<PathBuf, Fault> {
    hearing.tell()?;
    let (say, words) = mpsc::channel();
    let (download, into, silence) = (download.clone(), into.to_path_buf(), pace.silence);
    thread::Builder::new().spawn(move || {
        let end = fetch::fetch(&download, &into, silence, &mut |have, of| {
            say.send(Word::Seen(have, of))
                .map_err(|_| io::Error::from(io::ErrorKind::Interrupted))
        });
        // Nobody is left to hear it when the try was left.
        drop(say.send(Word::End(end)));
    })?;
    loop {
        match words.recv_timeout(pace.tick) {
            Ok(Word::Seen(have, of)) => {
                *came = true;
                hearing.now = Now::Coming { have, of };
                hearing.tell()?;
            }
            Ok(Word::End(end)) => return end,
            Err(RecvTimeoutError::Timeout) => hearing.tell()?,
            Err(RecvTimeoutError::Disconnected) => {
                return Err(Fault::Disk(io::Error::other("the download broke off")));
            }
        }
    }
}

/// Waits `wait`, telling who listens at every `tick`.
fn pause(wait: Duration, tick: Duration, hearing: &mut Hearing<'_>) -> Result<(), Fault> {
    let until = Instant::now() + wait;
    loop {
        hearing.tell()?;
        let left = until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Ok(());
        }
        thread::sleep(left.min(tick));
    }
}

#[cfg(test)]
#[path = "patient_tests.rs"]
mod tests;
