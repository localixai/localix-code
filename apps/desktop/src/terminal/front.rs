//! The program in front in a terminal, by the arguments the daemon reads of it (`foreground`):
//! known by the name it was started as (`claude`, `codex`), so a program the person typed in a
//! shell is known as well as one the terminal was opened with. A script run by its runtime
//! (`node …/claude`) is known by the script, and its command line starts there.

/// Runtimes a program may be a script of: the script names it.
const RUNTIMES: [&str; 6] = ["node", "bun", "deno", "python", "python3", "ruby"];

/// The command line `args` as it names its program: from the script where a runtime runs one.
pub(super) fn from_script(args: Vec<String>) -> Vec<String> {
    let runtime = (args.first()).is_some_and(|first| {
        let file = first.rsplit('/').next().unwrap_or(first);
        RUNTIMES.contains(&file)
    });
    let script = (args.iter().skip(1)).position(|arg| !arg.starts_with('-'));
    match (runtime, script) {
        (true, Some(at)) => args.into_iter().skip(at + 1).collect(),
        _ => args,
    }
}

/// The name a program with arguments `args` goes by: its file's name (a login shell's dash
/// dropped), or its script's where a runtime runs one; none for no arguments.
#[must_use]
pub fn named(args: &[String]) -> Option<String> {
    let base = |arg: &str| arg.rsplit('/').next().unwrap_or(arg).to_string();
    let first = base(args.first()?);
    let first = first
        .strip_prefix('-')
        .map_or_else(|| first.clone(), str::to_string);
    if !RUNTIMES.contains(&first.as_str()) {
        return Some(first);
    }
    let script = args.iter().skip(1).find(|arg| !arg.starts_with('-'));
    Some(script.map_or(first, |script| base(script)))
}

#[cfg(test)]
#[path = "front_tests.rs"]
mod tests;
