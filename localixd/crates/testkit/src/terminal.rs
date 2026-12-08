//! A terminal's input made raw enough for a program to read what a client sent as it was sent:
//! `test-program hex` asks for it before it reads. Each system has its own way; this is a test's
//! tool (R5), so it names them.

/// The terminal's input, not echoed (`stty -echo`, as the shell line it replaces did).
///
/// # Errors
/// When `stty` cannot run.
#[cfg(unix)]
pub fn raw_input() -> std::io::Result<()> {
    std::process::Command::new("stty")
        .arg("-echo")
        .status()
        .map(drop)
}

/// The console's input as its own sequences, not echoed, not edited as a line.
///
/// # Errors
/// What the system said: the input is not a console.
#[cfg(windows)]
pub fn raw_input() -> std::io::Result<()> {
    localixd_os::windows::console::raw_input()
}
