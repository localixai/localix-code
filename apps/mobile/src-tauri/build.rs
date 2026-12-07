//! Tauri's build step, and the build's channel.
//!
//! `LOCALIX_CODE_CHANNEL` is `prod` (also when unset) or `dev`. A prod build trusts only the
//! release key and reads only the published manifest. A dev build, for trying an unreleased
//! localixd or app, is compiled with `cfg(dev_channel)`: it reads its updates from the Mac that
//! serves them (`scripts/dev-updates.mjs`; `LOCALIX_CODE_DEV_HOST`, or the device's own loopback
//! that `adb reverse` carries to the Mac when unset) and trusts the Mac's test key. Nothing of the dev channel is compiled into a
//! prod build.

use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::exit;

/// Where the Mac serves a dev build's updates.
const DEV_PORT: u16 = 8766;

/// The device's own loopback, which `adb reverse tcp:8766 tcp:8766` carries to the Mac: the same
/// for the emulator and a phone on adb, and steadier than the emulator's route to its host.
const LOOPBACK: &str = "127.0.0.1";

fn main() {
    println!("cargo::rustc-check-cfg=cfg(dev_channel)");
    println!("cargo::rerun-if-env-changed=LOCALIX_CODE_CHANNEL");
    println!("cargo::rerun-if-env-changed=LOCALIX_CODE_DEV_HOST");
    match env::var("LOCALIX_CODE_CHANNEL").as_deref() {
        Err(_) | Ok("prod") => {}
        Ok("dev") => dev(),
        Ok(other) => fail(&format!(
            "LOCALIX_CODE_CHANNEL is prod or dev, not {other:?}"
        )),
    }
    tauri_build::build();
}

/// A dev build: its test key and the Mac's address, given to the code at compile time.
fn dev() {
    let home = env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    let key = home.join(".localix-code-dev/update-key.pub");
    println!("cargo::rerun-if-changed={}", key.display());
    let Ok(line) = fs::read_to_string(&key) else {
        fail(&format!(
            "a dev build needs {}: run `node scripts/dev-updates.mjs key`",
            key.display()
        ))
    };
    let host = env::var("LOCALIX_CODE_DEV_HOST").unwrap_or_else(|_| LOOPBACK.to_owned());
    println!("cargo::rustc-cfg=dev_channel");
    println!("cargo::rustc-env=LOCALIX_CODE_DEV_KEY={}", line.trim());
    println!("cargo::rustc-env=LOCALIX_CODE_DEV_URL=http://{host}:{DEV_PORT}/manifest.json");
}

/// Stops the build with `why`.
fn fail(why: &str) -> ! {
    eprintln!("error: {why}");
    exit(1)
}
