//! On a Mac the executable says why it asks for the microphone (`macos/Info.plist`, put inside it
//! by `build.rs`): without the words macOS ends a program that asks, and the release refuses it.
#![cfg(target_os = "macos")]

#[test]
fn the_executable_says_why_it_asks_for_the_microphone() {
    let program = std::fs::read(env!("CARGO_BIN_EXE_localixd")).unwrap();
    let reason = include_bytes!("../macos/Info.plist");
    assert!(
        program.windows(reason.len()).any(|part| part == reason),
        "macos/Info.plist is not inside the executable"
    );
}
