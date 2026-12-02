//! The `llxcode` binary.

use std::process::ExitCode;

fn main() -> ExitCode {
    llxcode::cli::run(std::env::args().skip(1).collect())
}
