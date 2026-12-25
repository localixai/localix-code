//! The builds for this machine an npm package leads to, read from the `package-lock.json` npm
//! writes for it. A package that ships a program names one package per platform among its optional
//! dependencies, and that one is nearly all of what is downloaded, so the daemon downloads it
//! itself, pinned to the SHA-512 the lock gives it, and counts its bytes
//! (`crates/localixd/src/install/ahead.rs`). Which of them fits is npm's own rule, from each
//! package's `os`, `cpu` and `libc`.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::archive::{ArchiveKind, archive_kind};
use crate::entry::Platform;
use crate::npm::Sha512;

/// A lock is refused above 32 MiB (one of hundreds of packages is a few hundred KiB).
pub const LOCK_MAX_BYTES: u64 = 32 * 1024 * 1024;

/// A package for one platform that a lock holds.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LockedBuild {
    /// Its tarball's address, as npm resolved it.
    pub tarball: String,
    /// The SHA-512 the lock pins it to.
    pub integrity: Sha512,
}

/// How Node.js names `platform`, as a package's `os`, `cpu` and `libc` do.
struct NodeNames {
    os: &'static str,
    cpu: &'static str,
    /// Linux's alone: npm reads `libc` nowhere else.
    libc: Option<&'static str>,
}

const fn node_names(platform: Platform) -> NodeNames {
    let (os, cpu, libc) = match platform {
        Platform::DarwinAarch64 => ("darwin", "arm64", None),
        Platform::DarwinX86_64 => ("darwin", "x64", None),
        Platform::LinuxAarch64 => ("linux", "arm64", Some("glibc")),
        Platform::LinuxAarch64Musl => ("linux", "arm64", Some("musl")),
        Platform::LinuxX86_64 => ("linux", "x64", Some("glibc")),
        Platform::LinuxX86_64Musl => ("linux", "x64", Some("musl")),
        Platform::WindowsAarch64 => ("win32", "arm64", None),
        Platform::WindowsX86_64 => ("win32", "x64", None),
    };
    NodeNames { os, cpu, libc }
}

/// The packages of `lock` made for some platforms alone that npm installs on `platform`, each
/// tarball once; a development dependency, one bundled in another, one from elsewhere than a
/// registry and one with no SHA-512 are left to npm. None for a lock of another shape.
#[must_use]
pub fn builds_for(lock: &Value, platform: Platform) -> Vec<LockedBuild> {
    let names = node_names(platform);
    let packages = lock.get("packages").and_then(Value::as_object);
    let builds: BTreeMap<String, Sha512> = packages
        .into_iter()
        .flat_map(|packages| packages.values())
        .filter(|package| for_some_platforms(package) && fits(package, &names))
        .filter(|package| !marked(package, "dev") && !marked(package, "inBundle"))
        .filter_map(|package| {
            let tarball = package.get("resolved")?.as_str()?;
            let fetched = tarball.starts_with("https://") || tarball.starts_with("http://");
            let integrity = Sha512::from_integrity(package.get("integrity")?.as_str()?)?;
            (fetched && archive_kind(tarball) == Ok(ArchiveKind::Tar))
                .then(|| (tarball.to_owned(), integrity))
        })
        .collect();
    builds
        .into_iter()
        .map(|(tarball, integrity)| LockedBuild { tarball, integrity })
        .collect()
}

fn marked(package: &Value, key: &str) -> bool {
    package.get(key).and_then(Value::as_bool) == Some(true)
}

fn for_some_platforms(package: &Value) -> bool {
    package.get("os").is_some() || package.get("cpu").is_some()
}

fn fits(package: &Value, names: &NodeNames) -> bool {
    let takes = |key: &str, name: &str| package.get(key).is_none_or(|list| allows(list, name));
    takes("os", names.os)
        && takes("cpu", names.cpu)
        && names.libc.is_none_or(|libc| takes("libc", libc))
}

/// npm's rule for one list: a name with `!` before it refuses, one without allows, and a list
/// that only refuses allows every other; `any` alone allows all.
fn allows(list: &Value, name: &str) -> bool {
    let named: Vec<&str> = match list {
        Value::String(one) => vec![one],
        Value::Array(several) => several.iter().filter_map(Value::as_str).collect(),
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::Object(_) => Vec::new(),
    };
    if named == ["any"] {
        return true;
    }
    let refuses = |each: &&str| each.strip_prefix('!').is_some();
    if named
        .iter()
        .any(|each| each.strip_prefix('!') == Some(name))
    {
        return false;
    }
    named.contains(&name) || named.iter().all(refuses)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    /// `printf abc | openssl dgst -sha512 -binary | base64`
    const SRI: &str = "sha512-3a81oZNherrMQXNJriBBMRLm+k6JqX6iCp7u5ktV05ohkpkqJ0/BqDa6PCOj/uu9RU1EI2Q86A4qmslPpUyknw==";

    fn package(name: &str, more: Value) -> Value {
        let mut package = json!({
            "version": "1.0.0", "optional": true, "integrity": SRI,
            "resolved": format!("https://registry.npmjs.org/{name}/-/{name}-1.0.0.tgz"),
        });
        if let (Some(package), Value::Object(more)) = (package.as_object_mut(), more) {
            package.extend(more);
        }
        package
    }

    fn found(lock: &Value, platform: Platform) -> Vec<String> {
        builds_for(lock, platform)
            .into_iter()
            .map(|build| {
                let file = build.tarball.rsplit('/').next().unwrap_or_default();
                file.trim_end_matches("-1.0.0.tgz").to_owned()
            })
            .collect()
    }

    #[test]
    fn the_builds_are_those_npm_would_install_here() {
        let lock = json!({ "lockfileVersion": 3, "packages": {
            "": { "name": "agent" },
            "node_modules/plain": package("plain", json!({})),
            "node_modules/mac": package("mac", json!({ "os": ["darwin"], "cpu": ["arm64"] })),
            "node_modules/mac-x64": package("mac-x64", json!({ "os": ["darwin"], "cpu": ["x64"] })),
            "node_modules/gnu": package("gnu", json!({ "os": ["linux"], "cpu": ["arm64"], "libc": ["glibc"] })),
            "node_modules/musl": package("musl", json!({ "os": ["linux"], "cpu": ["arm64"], "libc": ["musl"] })),
            "node_modules/win": package("win", json!({ "os": ["win32"], "cpu": ["x64"] })),
            "node_modules/not-win": package("not-win", json!({ "os": ["!win32"] })),
        } });
        assert_eq!(found(&lock, Platform::DarwinAarch64), ["mac", "not-win"]);
        assert_eq!(found(&lock, Platform::DarwinX86_64), ["mac-x64", "not-win"]);
        assert_eq!(found(&lock, Platform::LinuxAarch64), ["gnu", "not-win"]);
        assert_eq!(
            found(&lock, Platform::LinuxAarch64Musl),
            ["musl", "not-win"]
        );
        assert_eq!(found(&lock, Platform::WindowsX86_64), ["win"]);
    }

    #[test]
    fn what_the_daemon_cannot_pin_or_npm_does_not_fetch_is_left_to_npm() {
        let mac = json!({ "os": ["darwin"] });
        let with = |more: Value| {
            let mut fields = mac.clone();
            if let (Some(fields), Value::Object(more)) = (fields.as_object_mut(), more) {
                fields.extend(more);
            }
            json!({ "packages": { "node_modules/a": package("a", fields) } })
        };
        assert_eq!(found(&with(json!({})), Platform::DarwinAarch64), ["a"]);
        for left in [
            json!({ "dev": true }),
            json!({ "inBundle": true }),
            json!({ "integrity": "sha1-qZk+NkcGgWq6PiVxeFDCbJzQ2J0=" }),
            json!({ "integrity": null }),
            json!({ "resolved": "file:../a.tgz" }),
            json!({ "resolved": "git+ssh://git@example.com/a.git" }),
        ] {
            let lock = with(left.clone());
            assert_eq!(
                found(&lock, Platform::DarwinAarch64),
                Vec::<String>::new(),
                "{left}"
            );
        }
        for lock in [json!({}), json!([]), json!({ "packages": [] })] {
            assert_eq!(builds_for(&lock, Platform::DarwinAarch64), Vec::new());
        }
    }

    #[test]
    fn a_tarball_two_packages_share_is_downloaded_once() {
        let mac = || package("a", json!({ "os": ["darwin"] }));
        let lock = json!({ "packages": {
            "node_modules/a": mac(), "node_modules/b/node_modules/a": mac(),
        } });
        assert_eq!(builds_for(&lock, Platform::DarwinAarch64).len(), 1);
    }

    #[test]
    fn a_list_allows_as_npm_reads_it() {
        assert!(allows(&json!(["linux", "darwin"]), "darwin"));
        assert!(!allows(&json!(["linux"]), "darwin"));
        assert!(!allows(&json!(["!darwin"]), "darwin"));
        assert!(allows(&json!(["!linux"]), "darwin"));
        assert!(allows(&json!("darwin"), "darwin"));
        assert!(allows(&json!("any"), "darwin"));
        assert!(!allows(&json!(["!linux", "win32"]), "darwin"));
    }
}
