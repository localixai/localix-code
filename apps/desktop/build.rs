//! The localixd the chats are built for: the version of the SDK they take
//! (`localixd/sdk/package.json`, the daemon's own version), written as a `Version` for
//! `update::localixd::NEEDS`. Read by hand: a build script with no dependencies.

use std::path::Path;

fn main() -> Result<(), String> {
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../localixd/sdk/package.json");
    println!("cargo:rerun-if-changed={}", manifest.display());
    let shown = manifest.display();
    let text = std::fs::read_to_string(&manifest).map_err(|why| format!("{shown}: {why}"))?;
    let version = text
        .lines()
        .find_map(|line| line.trim().strip_prefix("\"version\":"))
        .map(|rest| rest.trim().trim_end_matches(',').trim_matches('"'))
        .ok_or_else(|| format!("{shown}: no version"))?;
    let parts = version
        .split('.')
        .map(|part| {
            part.parse::<u32>()
                .map_err(|why| format!("{version} is not x.y.z: {why}"))
        })
        .collect::<Result<Vec<_>, _>>()?;
    let [major, minor, patch] = parts[..] else {
        return Err(format!("{version} is not x.y.z"));
    };
    let out = std::env::var("OUT_DIR").map_err(|why| format!("OUT_DIR: {why}"))?;
    let out = Path::new(&out).join("localixd_needs.rs");
    std::fs::write(&out, format!("Version({major}, {minor}, {patch})\n"))
        .map_err(|why| format!("{}: {why}", out.display()))
}
