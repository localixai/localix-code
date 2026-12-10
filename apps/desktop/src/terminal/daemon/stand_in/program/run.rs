//! The commands the stand-in's small shell knows, each run as one step: what it prints, the
//! status it ends with, and what it then waits for.

use std::time::Duration;

use super::super::words;
use super::{AGENT_EXIT, AGENT_WAITS, Program, Waiting};

impl Program {
    /// Runs one step: a command it knows, else one that waits until it is closed.
    pub(super) fn run(&mut self, step: &str) {
        let words = words::words(step, &self.vars);
        let words = match words.first().map(String::as_str) {
            Some("exec") => words.into_iter().skip(1).collect(),
            _ => words,
        };
        let status = match words.iter().map(String::as_str).collect::<Vec<_>>()[..] {
            [] | ["true"] => 0,
            ["false"] => 1,
            ["printf", format, ref args @ ..] => {
                let args: Vec<String> = args.iter().map(|&arg| arg.to_owned()).collect();
                self.print(&words::printf(format, &args));
                0
            }
            ["echo", ref args @ ..] => {
                self.print(&format!("{}\n", args.join(" ")));
                0
            }
            ["seq", from, to] => {
                let (from, to) = (from.parse().unwrap_or(1), to.parse().unwrap_or(0));
                (from..=to).for_each(|n: u64| self.print(&format!("{n}\n")));
                0
            }
            ["sh" | "bash" | "zsh"] => {
                // A shell of its own, unmarked: it runs each line typed into it.
                self.waiting = Waiting::Commands;
                0
            }
            ["sh" | "bash" | "zsh", "-c", line] => {
                let inner = words::steps(line);
                inner
                    .into_iter()
                    .rev()
                    .for_each(|step| self.steps.push_front(step));
                0
            }
            ["exit", ref code @ ..] => {
                let code = code.first().and_then(|code| code.parse().ok()).unwrap_or(0);
                // The shell itself ends, or the command's own: either way the terminal's program.
                self.steps.clear();
                self.ended = Some(code);
                return;
            }
            ["read", name] => {
                self.waiting = Waiting::Line(name.to_owned());
                0
            }
            ["sleep", time] => {
                let seconds: f64 = time.parse().unwrap_or(0.0);
                self.waiting = Waiting::Sleep(Duration::from_secs_f64(seconds.max(0.0)));
                0
            }
            ["cat"] => {
                self.waiting = Waiting::Echo;
                0
            }
            ["claude", ref args @ ..] => {
                self.print(&format!("stand-in claude {}\n", args.join(" ")));
                match self.vars.get(AGENT_EXIT).and_then(|code| code.parse().ok()) {
                    Some(code) => code,
                    None => {
                        let waits = words::steps(AGENT_WAITS);
                        waits
                            .into_iter()
                            .rev()
                            .for_each(|step| self.steps.push_front(step));
                        0
                    }
                }
            }
            [.., "&"] => {
                self.vars.insert("!".into(), (self.pid + 2).to_string());
                0
            }
            _ => {
                self.waiting = Waiting::Close;
                0
            }
        };
        self.vars.insert("?".into(), status.to_string());
    }
}
