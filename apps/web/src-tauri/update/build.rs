//! The build's update channel, the one place every system's app takes it from.
//!
//! `LOCALIX_CODE_CHANNEL` is `prod` (also when unset), `play` or `dev`. A prod build trusts only the
//! release key and reads only the published manifest. A `play` build (`cfg(play_channel)`) is a prod
//! build that Google Play installs and updates: it takes the servers' updates from the same manifest
//! and never its own app from it. A dev build, for trying an unreleased app
//! or localixd, is compiled with `cfg(dev_channel)`: it reads its updates from the Mac that serves
//! them (`scripts/dev-updates.mjs`, port 8766; `LOCALIX_CODE_DEV_HOST`, else the device's own
//! loopback, which `adb reverse` carries to the Mac for a phone) and trusts the Mac's test key
//! (`$LOCALIX_CODE_DEV_HOME`, `~/.localix-code-dev/web` when unset). Nothing of the dev channel is
//! compiled into a prod build.

use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::exit;

/// Where the Mac serves a dev build's updates.
const DEV_PORT: u16 = 8766;

fn main() {
    println!("cargo::rustc-check-cfg=cfg(dev_channel, play_channel)");
    println!("cargo::rerun-if-env-changed=LOCALIX_CODE_CHANNEL");
    println!("cargo::rerun-if-env-changed=LOCALIX_CODE_DEV_HOST");
    println!("cargo::rerun-if-env-changed=LOCALIX_CODE_DEV_HOME");
    match env::var("LOCALIX_CODE_CHANNEL").as_deref() {
        Err(_) | Ok("prod") => {}
        Ok("play") => println!("cargo::rustc-cfg=play_channel"),
        Ok("dev") => dev(),
        Ok(other) => fail(&format!(
            "LOCALIX_CODE_CHANNEL is prod, play or dev, not {other:?}"
        )),
    }
}

/// A dev build: its test key and the Mac's address, given to the code at compile time.
fn dev() {
    let home = env::var_os("LOCALIX_CODE_DEV_HOME").map_or_else(
        || {
            env::var_os("HOME")
                .map(PathBuf::from)
                .unwrap_or_default()
                .join(".localix-code-dev/web")
        },
        PathBuf::from,
    );
    let key = home.join("update-key.pub");
    println!("cargo::rerun-if-changed={}", key.display());
    let Ok(line) = fs::read_to_string(&key) else {
        fail(&format!(
            "a dev build needs {}: run `node scripts/dev-updates.mjs key`",
            key.display()
        ))
    };
    let host = env::var("LOCALIX_CODE_DEV_HOST").unwrap_or_else(|_| "127.0.0.1".to_owned());
    println!("cargo::rustc-cfg=dev_channel");
    println!("cargo::rustc-env=LOCALIX_CODE_DEV_KEY={}", line.trim());
    println!("cargo::rustc-env=LOCALIX_CODE_DEV_URL=http://{host}:{DEV_PORT}/manifest.json");
}

/// Stops the build with `why`.
fn fail(why: &str) -> ! {
    eprintln!("error: {why}");
    exit(1)
}
