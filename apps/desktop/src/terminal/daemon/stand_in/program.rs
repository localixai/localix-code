//! What runs in a stand-in terminal: a small shell that plays the lines tests give it (`printf`,
//! `echo`, `seq`, `read`, `sleep`, `exit`, `cat`, `sh -c`, a `while read` loop), what it printed,
//! the marks a shell of the daemon's says (prompt, command started, ended), and the program in
//! front. A terminal opened with no command is the person's shell, with a `$ ` prompt and its
//! marks; one opened with a command runs it and ends with its status, as `shell -c` does. A
//! program it does not know runs until it is closed, its input echoed as a terminal's is.
//!
//! A shell given [`UNMARKED`] marks nothing, as one localixd cannot mark. A line typed while
//! nothing reads waits for what reads next. `claude` is a stand-in for the coding agent: it says what it was started with, a moment later
//! `ready`, and waits for a line under its own name, as the agent waits for the person; with
//! [`AGENT_EXIT`] among the terminal's variables it ends with that status at once, as one whose
//! session is not found does.

use std::collections::{HashMap, VecDeque};
use std::time::Duration;

use super::words::{self, Step};

mod run;

/// The variable that makes the stand-in agent end at once, with its value as its status.
pub const AGENT_EXIT: &str = "LOCALIX_STAND_IN_AGENT_EXIT";

/// The variable that makes the person's shell mark nothing, as a shell localixd cannot mark.
pub const UNMARKED: &str = "LOCALIX_STAND_IN_UNMARKED";

/// What the stand-in agent does once it said how it was started.
const AGENT_WAITS: &str = "sleep 0.3; echo ready; read line";

/// A mark the shell says.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Mark {
    Prompt,
    Started,
    Ended(i32),
}

/// What the program waits for before it goes on.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Waiting {
    /// Nothing: the next step runs, or the shell prompts.
    Nothing,
    /// A line typed, into this variable.
    Line(String),
    /// Lines typed, each running a loop's body.
    Lines { name: String, body: Vec<Step> },
    /// Lines typed, each printed back (`cat`).
    Echo,
    /// Time: `woke` goes on.
    Sleep(Duration),
    /// Lines typed, each run as a command (a shell started with no command line of its own).
    Commands,
    /// Its close: a program the stand-in does not know.
    Close,
}

/// A stand-in terminal's program and what it printed.
pub(super) struct Program {
    /// Every line printed, the last the one the cursor is on.
    lines: Vec<String>,
    /// What was typed of a line not yet ended.
    typing: String,
    /// Lines typed while nothing read them, kept for what reads next, as a terminal keeps them.
    pending: VecDeque<String>,
    vars: HashMap<String, String>,
    steps: VecDeque<Step>,
    waiting: Waiting,
    /// Whether it is the person's shell, which prompts and marks.
    shell: bool,
    /// Whether the shell says its marks: not with [`UNMARKED`] among its variables.
    marked: bool,
    /// The command at work, at the shell; none at its prompt.
    running: Option<Vec<String>>,
    marks: Vec<Mark>,
    ended: Option<i32>,
    pid: u32,
}

impl Program {
    /// A program in a terminal opened with `command` (none: the person's shell) and the
    /// variables `env`, its screen showing `restore` first; its process `pid`.
    pub(super) fn new(
        command: Option<&str>,
        restore: Option<&str>,
        env: &[(String, String)],
        pid: u32,
    ) -> Self {
        let mut program = Self {
            lines: vec![String::new()],
            typing: String::new(),
            pending: VecDeque::new(),
            vars: env.iter().cloned().collect(),
            steps: VecDeque::new(),
            waiting: Waiting::Nothing,
            shell: command.is_none(),
            marked: !env.iter().any(|(name, _)| name == UNMARKED),
            running: None,
            marks: vec![],
            ended: None,
            pid,
        };
        if let Some(restore) = restore {
            program.print(restore);
            program.print("\n");
        }
        match command {
            Some(command) => {
                program.running = Some(words::words(command, &program.vars));
                program.steps = words::steps(command).into();
            }
            None => program.prompt(),
        }
        program.go_on();
        program
    }

    /// `text` typed into it: echoed as a terminal does, each line ended by a return handed to
    /// what reads it; Control-C stops what runs, Control-D ends what reads.
    pub(super) fn typed(&mut self, text: &str) {
        for c in text.chars() {
            match c {
                '\r' | '\n' => {
                    self.print("\n");
                    let line = std::mem::take(&mut self.typing);
                    self.line(&line);
                }
                '\u{7f}' | '\u{8}' => {
                    if self.typing.pop().is_some() {
                        self.unprint();
                    }
                }
                '\u{3}' => self.interrupt(),
                '\u{4}' if self.typing.is_empty() => self.eof(),
                c if c.is_control() => {}
                c => {
                    self.typing.push(c);
                    self.print(&c.to_string());
                }
            }
        }
    }

    /// The time it slept is up: it goes on.
    pub(super) fn woke(&mut self) {
        if matches!(self.waiting, Waiting::Sleep(_)) {
            self.waiting = Waiting::Nothing;
            self.go_on();
        }
    }

    /// How long it sleeps now, if it does: who holds it wakes it then.
    pub(super) fn sleeps(&self) -> Option<Duration> {
        if let Waiting::Sleep(time) = self.waiting {
            Some(time)
        } else {
            None
        }
    }

    /// The screen's lines, the last `rows` printed, and the cursor's column and row.
    pub(super) fn screen(&self, rows: usize) -> (Vec<String>, (usize, usize)) {
        let from = self.lines.len().saturating_sub(rows);
        let shown: Vec<String> = self.lines.iter().skip(from).cloned().collect();
        let at = shown.last().map_or(0, |line| line.chars().count());
        let row = shown.len().saturating_sub(1);
        (shown, (at, row))
    }

    /// Everything it printed, history and screen.
    pub(super) fn text(&self) -> String {
        self.lines.join("\n")
    }

    /// The history emptied, the last `rows` lines (the screen) kept (`terminals/clear`).
    pub(super) fn clear(&mut self, rows: usize) {
        let from = self.lines.len().saturating_sub(rows);
        self.lines.drain(..from);
    }

    /// The marks said since the last call.
    pub(super) fn marks(&mut self) -> Vec<Mark> {
        std::mem::take(&mut self.marks)
    }

    /// Its exit status, once it ended.
    pub(super) const fn ended(&self) -> Option<i32> {
        self.ended
    }

    /// Whether a command the shell's marks said started is at work, and if so whether it reads
    /// whole lines (it may be asking a question); none at the prompt and in a terminal with no
    /// shell, which marks nothing.
    pub(super) fn at_work(&self) -> Option<bool> {
        let reads = matches!(
            self.waiting,
            Waiting::Line(_) | Waiting::Lines { .. } | Waiting::Echo
        );
        (self.shell && self.marked && self.running.is_some()).then_some(reads)
    }

    /// The process in front and its arguments: the shell at its prompt, else the command.
    pub(super) fn front(&self) -> (u32, Vec<String>) {
        match (&self.running, self.shell) {
            (Some(running), true) => (self.pid + 1, running.clone()),
            (Some(running), false) => (self.pid, running.clone()),
            (None, _) => (self.pid, vec!["zsh".to_owned()]),
        }
    }

    fn line(&mut self, line: &str) {
        match std::mem::replace(&mut self.waiting, Waiting::Nothing) {
            Waiting::Line(name) => {
                self.vars.insert(name, line.to_owned());
            }
            Waiting::Lines { name, body } => {
                // The body runs with the line, then the loop reads the next.
                self.vars.insert(name.clone(), line.to_owned());
                let mut next: VecDeque<Step> = body.iter().cloned().collect();
                next.push_back(Step::Loop { name, body });
                next.extend(self.steps.drain(..));
                self.steps = next;
            }
            Waiting::Echo => {
                self.print(&format!("{line}\n"));
                self.waiting = Waiting::Echo;
                return;
            }
            Waiting::Commands => {
                // The line's steps, then the shell reads the next.
                let mut next: VecDeque<Step> = words::steps(line).into();
                next.push_back(Step::Run("sh".to_owned()));
                next.extend(self.steps.drain(..));
                self.steps = next;
            }
            Waiting::Nothing if self.shell && self.running.is_none() => {
                if line.trim().is_empty() {
                    self.prompt();
                    return;
                }
                self.mark(Mark::Started);
                self.running = Some(words::words(line, &self.vars));
                self.steps = words::steps(line).into();
            }
            other @ (Waiting::Nothing | Waiting::Sleep(_) | Waiting::Close) => {
                self.waiting = other;
                self.pending.push_back(line.to_owned());
                return;
            }
        }
        self.go_on();
    }

    /// Runs steps until one waits, or none is left; then a line typed ahead is read by what
    /// reads now.
    fn go_on(&mut self) {
        self.advance();
        if self.reads()
            && let Some(line) = self.pending.pop_front()
        {
            self.line(&line);
        }
    }

    /// Whether what runs reads a line now: a read, a loop, `cat`, a shell at its prompt.
    fn reads(&self) -> bool {
        self.ended.is_none()
            && match self.waiting {
                Waiting::Line(_) | Waiting::Lines { .. } | Waiting::Echo | Waiting::Commands => {
                    true
                }
                Waiting::Nothing => self.shell && self.running.is_none(),
                Waiting::Sleep(_) | Waiting::Close => false,
            }
    }

    /// Runs steps until one waits, or none is left: then the shell prompts, or the program ends.
    fn advance(&mut self) {
        while self.waiting == Waiting::Nothing && self.ended.is_none() {
            let Some(step) = self.steps.pop_front() else {
                let status = self.status();
                if self.shell && self.running.take().is_some() {
                    self.mark(Mark::Ended(status));
                    self.prompt();
                } else if !self.shell {
                    self.ended = Some(status);
                }
                return;
            };
            match step {
                Step::Loop { name, body } => self.waiting = Waiting::Lines { name, body },
                Step::Run(step) => self.run(&step),
            }
        }
    }

    fn interrupt(&mut self) {
        self.typing.clear();
        self.print("^C\n");
        self.steps.clear();
        self.waiting = Waiting::Nothing;
        self.vars.insert("?".into(), "130".into());
        if self.shell && self.running.is_none() {
            self.prompt();
            return;
        }
        self.go_on();
    }

    fn eof(&mut self) {
        match self.waiting {
            Waiting::Line(_) | Waiting::Lines { .. } | Waiting::Echo | Waiting::Commands => {
                self.waiting = Waiting::Nothing;
                self.go_on();
            }
            Waiting::Nothing if self.shell && self.running.is_none() => self.ended = Some(0),
            Waiting::Nothing | Waiting::Sleep(_) | Waiting::Close => {}
        }
    }

    fn status(&self) -> i32 {
        (self.vars.get("?"))
            .and_then(|status| status.parse().ok())
            .unwrap_or(0)
    }

    fn prompt(&mut self) {
        self.print("$ ");
        self.mark(Mark::Prompt);
    }

    fn mark(&mut self, mark: Mark) {
        if self.marked {
            self.marks.push(mark);
        }
    }

    fn print(&mut self, text: &str) {
        for (n, piece) in text.split('\n').enumerate() {
            if n > 0 {
                self.lines.push(String::new());
            }
            if let Some(last) = self.lines.last_mut() {
                last.push_str(piece.trim_end_matches('\r'));
            }
        }
    }

    fn unprint(&mut self) {
        if let Some(last) = self.lines.last_mut() {
            last.pop();
        }
    }
}

#[cfg(test)]
#[path = "program_tests.rs"]
mod tests;
