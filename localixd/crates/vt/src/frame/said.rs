//! What a program tells its terminal beyond the screen, as the engine heard it, in order: a new
//! title (OSC 0, 2), the folder it says it is in (OSC 7), the bell, a copy for the person's
//! clipboard (OSC 52), a note for the person (OSC 9, 777), what it says it is doing (OSC 7501,
//! the program status protocol), a step of a command its shell reports (OSC 133), and a full
//! reset. The words are the program's and untrusted: an engine hands them over as plain text on
//! one line, bounded ([`WORDS_MOST`]), never acted on.

/// The most characters an engine keeps of one string a program says (a title, a folder, a note's
/// title or body, a status's words). A copy has its own bound, a mebibyte.
pub const WORDS_MOST: usize = 1024;

/// The most things an engine keeps heard until it is asked: past it, what a program says in the
/// same breath is dropped (a program that says thousands of things in one read is not talking to
/// a person). A title, a folder, a bell and a copy are each kept once, the latest.
pub const SAID_MOST: usize = 256;

/// One thing a program told its terminal.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Said {
    /// Its title is now this; empty, it cleared it.
    Title(String),
    /// The folder it says it is in, as it said it: a `file://` address (OSC 7) or a path; empty,
    /// it cleared it.
    Cwd(String),
    /// It rang the bell.
    Bell,
    /// It asked for this plain text on the person's clipboard.
    Copied(String),
    /// It asked the person be told this.
    Notice(Notice),
    /// It reported what it, or a part of its work, is doing.
    Status(Status),
    /// Its shell reported a step of a command.
    Step(Step),
    /// It reset the terminal whole (RIS): its title, its folder and its statuses are gone.
    Reset,
}

/// A note a program asks the person be told: a title (empty when it gave none) and a body.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Notice {
    /// Its title; empty when the program gave none.
    pub title: String,
    /// What it says.
    pub body: String,
}

/// A report of what a program, or a part of its work, is doing (OSC 7501). A report replaces
/// its record whole; [`StatusState::Clear`] takes the record and every record under it away.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Status {
    /// The record it is about: empty for the program itself; `a/b` is a part of `a`.
    pub id: String,
    /// What it is doing.
    pub state: StatusState,
    /// What it needs of the person, while it is blocked.
    pub needs: Option<Needs>,
    /// How far along it is, 0 to 100; none when it gave no number.
    pub progress: Option<u8>,
    /// The program's stable name for machines (`cargo`); empty when it gave none.
    pub app: String,
    /// A short label for people; empty when it gave none.
    pub title: String,
    /// One line for people of what it does or waits for; empty when it gave none.
    pub message: String,
}

/// What a program says it is doing.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord)]
pub enum StatusState {
    /// At rest, waiting for the person's next instruction.
    #[default]
    Idle,
    /// Working on its own.
    Working,
    /// It finished a piece of work, ready for the person to look at.
    Done,
    /// It cannot go on until the person does something.
    Blocked,
    /// It failed and stopped.
    Error,
    /// Not a state: the record, and every record under it, is gone.
    Clear,
}

/// What a blocked program needs of the person.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Needs {
    /// A yes to do something.
    Permission,
    /// An answer to type.
    Question,
    /// A sign-in, a password, a token.
    Auth,
}

/// A step of a command, as the shell reports it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    /// A prompt is drawn (`A`).
    Prompt,
    /// What follows is typed at it (`B`).
    Input,
    /// The command runs, and what follows is its output (`C`).
    Output,
    /// The command ended (`D`), with its exit code when the shell gave one.
    Ended(Option<i32>),
}

/// `text` as words a program says: no control character (each a space), at most
/// [`WORDS_MOST`] characters, the blanks at its ends left out.
#[must_use]
pub fn words(text: &str) -> String {
    let plain: String = (text.chars())
        .map(|ch| if ch.is_control() { ' ' } else { ch })
        .take(WORDS_MOST)
        .collect();
    plain.trim().to_owned()
}
