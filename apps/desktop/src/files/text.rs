//! A file as an editor holds it: its text with plain line ends, how the disk writes it (its line
//! ends and its mark of byte order, given back on a save), and a stamp of the bytes the disk
//! held, so a change by another hand is told from the editor's own save. The bytes themselves
//! are read and written by localixd (`files::ops::Files`); this is only what an editor makes of
//! them.

/// The largest file read as text: its text, and what a person left unsaved in it, reach an
/// editor's page whole, in one frame of the size a tab takes at once.
pub const LARGEST: u64 = 2 * 1024 * 1024;

const BOM: &str = "\u{feff}";

/// How the disk writes a file's text.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Shape {
    /// Lines end with a carriage return and a line feed.
    pub crlf: bool,
    /// The text starts with a mark of byte order.
    pub bom: bool,
}

/// The bytes the disk held when a file was read or written: their length and their SHA-256,
/// as localixd says them. A write names it as the version it replaces.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Stamp {
    size: u64,
    hash: String,
}

/// A file read as text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Text {
    pub text: String,
    pub shape: Shape,
    pub stamp: Stamp,
}

/// Why a path was not read as text.
#[derive(Debug)]
pub enum Unread {
    Gone,
    Folder,
    /// Its length, past [`LARGEST`].
    Large(u64),
    /// Not UTF-8 text: a picture, a program, text in another encoding.
    Binary,
    /// The words of what failed.
    Failed(String),
}

impl From<std::io::Error> for Unread {
    fn from(why: std::io::Error) -> Self {
        let kind = why.kind();
        if kind == std::io::ErrorKind::NotFound {
            Self::Gone
        } else if kind == std::io::ErrorKind::IsADirectory {
            Self::Folder
        } else {
            Self::Failed(why.to_string())
        }
    }
}

/// Why a save wrote nothing.
#[derive(Debug, PartialEq, Eq)]
pub enum Unwritten {
    /// The file is not the version the save names any more: another hand wrote it, made it
    /// or took it away.
    Moved,
    /// The words of what failed.
    Failed(String),
}

/// The text `whole`, as the disk holds it, held as an editor holds it: its line ends plain and
/// its mark of byte order taken off, both kept in its shape.
pub fn held(whole: String, stamp: Stamp) -> Text {
    let bom = whole.starts_with(BOM);
    let body = whole.strip_prefix(BOM).unwrap_or(&whole);
    // The first line's end is the file's: a file is written one way.
    let crlf = (body.split_once('\n')).is_some_and(|(first, _)| first.ends_with('\r'));
    let text = if body.contains('\r') {
        body.replace("\r\n", "\n")
    } else if bom {
        body.to_string()
    } else {
        whole
    };
    Text {
        text,
        shape: Shape { crlf, bom },
        stamp,
    }
}

/// `text` as the disk is to hold it, in `shape`.
pub fn written(text: &str, shape: Shape) -> String {
    let mut whole = String::with_capacity(text.len() + BOM.len());
    if shape.bom {
        whole.push_str(BOM);
    }
    if shape.crlf {
        whole.push_str(&text.replace('\n', "\r\n"));
    } else {
        whole.push_str(text);
    }
    whole
}

impl Stamp {
    /// Bytes of `size` whose SHA-256 is `hash`, in hex.
    pub fn new(size: u64, hash: String) -> Self {
        Self { size, hash }
    }

    /// The SHA-256 in hex: what a write names as the version it replaces.
    pub fn hash(&self) -> &str {
        &self.hash
    }

    /// The bytes it names, in short, as a draft keeps them: their length and the first eight
    /// bytes of their hash.
    pub fn bytes(&self) -> (u64, u64) {
        let short = (self.hash.get(..16)).and_then(|head| u64::from_str_radix(head, 16).ok());
        (self.size, short.unwrap_or(0))
    }

    /// Whether `other` names the same bytes, whenever each was written.
    pub fn same_bytes(&self, other: &Self) -> bool {
        self.size == other.size && self.hash == other.hash
    }
}

#[cfg(test)]
#[path = "text_tests.rs"]
mod tests;
