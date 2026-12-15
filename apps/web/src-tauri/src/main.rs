//! The desktop entry of the shell. Phones start the app from `lib.rs` (its mobile entry point);
//! this lets the same crate build and be checked on the computer it is written on.

fn main() {
    localix_code_lib::run();
}
