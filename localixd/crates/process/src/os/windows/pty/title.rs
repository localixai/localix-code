//! The console's own title, folded out of a terminal's output at the edge: a pseudo console
//! names itself after the program it started and says so (`ESC ] 0 ; <its path> BEL`) before
//! the program has written anything, the path after a word and a colon where the program runs
//! elevated (`Administrator: <its path>`, in the system's language). That is the system's word,
//! not the program's, and a
//! terminal on Unix has none, so a client is told the same on both. A title the program sets
//! itself, any other, passes on.

use std::borrow::Cow;

/// ESC, the start of every sequence.
const ESC: u8 = 0x1b;
/// BEL, one end of a title.
const BEL: u8 = 0x07;
/// The most an elevated console puts before its path (`Administrator: `, in any language).
const PREFIX_MAX: usize = 64;

/// What one look at a sequence found.
enum Found {
    /// The console's own title, this long.
    Own(usize),
    /// Some other sequence, or plain text: it passes on.
    Other,
    /// The bytes end before it can be told: held for the next read.
    Partial,
}

/// Takes the console's own title out of a terminal's output, read by read.
#[derive(Debug)]
pub(super) struct ConsoleTitle {
    /// The title the console gives itself: the program's path.
    own: Vec<u8>,
    /// The start of a sequence the last read ended in.
    held: Vec<u8>,
}

impl ConsoleTitle {
    /// For a console started with `program`, the absolute path it names itself after.
    pub(super) fn new(program: &str) -> Self {
        Self {
            own: program.as_bytes().to_ascii_lowercase(),
            held: Vec::new(),
        }
    }

    /// Whether `bytes`, from an ESC, are the console's own title, something else, or too few.
    fn look(&self, bytes: &[u8]) -> Found {
        // `ESC ] 0 ;` or `ESC ] 2 ;`: the window's title, which is all a console says of its own.
        let head = [ESC, b']'];
        let Some(kind) = bytes.get(2) else {
            return if head.starts_with(bytes) {
                Found::Partial
            } else {
                Found::Other
            };
        };
        if bytes.get(..2) != Some(&head[..]) || !matches!(kind, b'0' | b'2') {
            return Found::Other;
        }
        match bytes.get(3) {
            None => return Found::Partial,
            Some(b';') => {}
            Some(_) => return Found::Other,
        }
        let title = bytes.get(4..).unwrap_or_default();
        let end = title.iter().position(|byte| *byte == BEL || *byte == ESC);
        let Some(end) = end else {
            // Longer than the console's own can be and still open: another title.
            return if title.len() > self.own.len() + PREFIX_MAX {
                Found::Other
            } else {
                Found::Partial
            };
        };
        let ending = match title.get(end) {
            Some(&BEL) => 1,
            _ => match title.get(end + 1) {
                Some(b'\\') => 2,
                Some(_) => return Found::Other,
                None => return Found::Partial,
            },
        };
        if self.is_own(title.get(..end).unwrap_or_default()) {
            Found::Own(4 + end + ending)
        } else {
            Found::Other
        }
    }

    /// Whether `said` is the console's own title: its path, alone or after a short word and `: `.
    fn is_own(&self, said: &[u8]) -> bool {
        let Some(cut) = said.len().checked_sub(self.own.len()) else {
            return false;
        };
        let (before, path) = said.split_at(cut);
        path.eq_ignore_ascii_case(&self.own)
            && (before.is_empty() || before.ends_with(b": ") && before.len() <= PREFIX_MAX)
    }

    /// `chunk` with the console's own title taken out; the start of a sequence it ends in is
    /// held until the next read says what it is.
    pub(super) fn fold<'a>(&mut self, chunk: &'a [u8]) -> Cow<'a, [u8]> {
        if self.held.is_empty() && !chunk.contains(&ESC) {
            return Cow::Borrowed(chunk);
        }
        let mut bytes = std::mem::take(&mut self.held);
        bytes.extend_from_slice(chunk);
        let mut out = Vec::with_capacity(bytes.len());
        let mut at = 0;
        while let Some(found) = bytes
            .get(at..)
            .and_then(|rest| rest.iter().position(|b| *b == ESC))
        {
            let start = at + found;
            out.extend_from_slice(bytes.get(at..start).unwrap_or_default());
            let rest = bytes.get(start..).unwrap_or_default();
            match self.look(rest) {
                Found::Own(len) => at = start + len,
                Found::Other => {
                    out.push(ESC);
                    at = start + 1;
                }
                Found::Partial => {
                    self.held = rest.to_vec();
                    return Cow::Owned(out);
                }
            }
        }
        out.extend_from_slice(bytes.get(at..).unwrap_or_default());
        Cow::Owned(out)
    }

    /// What was held when the output ends: it was not the console's title.
    pub(super) fn rest(&mut self) -> Vec<u8> {
        std::mem::take(&mut self.held)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PATH: &str = r"C:\src\fake-agent.exe";

    #[test]
    fn the_consoles_own_title_goes_and_every_other_byte_stays() {
        let mut title = ConsoleTitle::new(PATH);
        let said = b"\x1b[?25l\x1b]0;c:\\SRC\\fake-agent.exe\x07\x1b[?25hsigned in";
        assert_eq!(&*title.fold(said), b"\x1b[?25l\x1b[?25hsigned in");
        let st = b"a\x1b]2;C:\\src\\fake-agent.exe\x1b\\b";
        assert_eq!(&*title.fold(st), b"ab");
        let elevated = "\x1b]0;Administrator: C:\\src\\fake-agent.exe\x07x";
        assert_eq!(&*title.fold(elevated.as_bytes()), b"x");
        let own = b"\x1b]0;my program\x07\x1b]8;;x\x07\x1b]0;C:\\src\\fake-agent.exe.old\x07";
        assert_eq!(&*title.fold(own), own);
        assert_eq!(&*title.fold(b"plain"), b"plain");
    }

    #[test]
    fn a_title_split_between_reads_is_held_until_it_can_be_told() {
        let whole = b"x\x1b]0;C:\\src\\fake-agent.exe\x07y\x1b]0;other\x07";
        for cut in 0..=whole.len() {
            let mut title = ConsoleTitle::new(PATH);
            let (first, second) = whole.split_at(cut);
            let mut out = title.fold(first).into_owned();
            out.extend_from_slice(&title.fold(second));
            out.extend_from_slice(&title.rest());
            assert_eq!(out, b"xy\x1b]0;other\x07", "cut at {cut}");
        }
        let mut title = ConsoleTitle::new(PATH);
        assert_eq!(&*title.fold(b"end\x1b]0"), b"end");
        assert_eq!(title.rest(), b"\x1b]0");
    }
}
