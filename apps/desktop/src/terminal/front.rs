//! The program in front in a terminal, by the arguments the daemon reads of it (`foreground`):
//! known by the name it was started as (`vim`, `htop`), so a program the person typed in a
//! shell is known as well as one the terminal was opened with. A script run by its runtime
//! (`node …/serve`) is known by the script.

/// Runtimes a program may be a script of: the script names it.
const RUNTIMES: [&str; 6] = ["node", "bun", "deno", "python", "python3", "ruby"];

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
