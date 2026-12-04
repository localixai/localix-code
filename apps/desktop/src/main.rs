//! The program of Localix Code: the app, with no command line of its own.

use std::process::ExitCode;

fn main() -> ExitCode {
    localix_code::start::run()
}
