//! What each fuzz target holds of its parser (V5), one function per target, shared by the
//! targets in `fuzz/fuzz_targets/registry_*.rs` (which take this file by path) and by `props`,
//! which runs them on stable over the corpora and over random text. Whatever the bytes: nothing
//! panics, an entry or a cache that reads writes back to what reads the same, and what an entry
//! becomes stays inside its folder.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "a property's failure is a panic, which the fuzzer catches"
)]

use localixd_contracts::access::PathFlavor;
use localixd_contracts::archive::{Member, MemberKind};
use localixd_registry::archive::{archive_kind, check_members, unsafe_name};
use localixd_registry::cache::RegistryCache;
use localixd_registry::definition::{InstallPlan, definition_for};
use localixd_registry::entry::EntryVersion;
use localixd_registry::names::{is_npm_name, npm_name, pypi_name};
use localixd_registry::npm::NpmPackage;
use localixd_registry::npm_lock::builds_for;
use localixd_registry::{Platform, parse_entry, parse_registry, shim_paths};

fn text(data: &[u8]) -> Option<&str> {
    std::str::from_utf8(data).ok()
}

/// The registry's JSON: every entry that reads writes back as itself, and becomes a plan or a
/// refusal on every platform; a build's command lies inside its own folder.
pub(crate) fn registry_entries(data: &[u8]) {
    let Ok(json) = serde_json::from_slice::<serde_json::Value>(data) else {
        return;
    };
    let Ok(parsed) = parse_registry(&json) else {
        return;
    };
    for entry in &parsed.entries {
        let written = serde_json::to_value(entry).unwrap();
        assert_eq!(
            parse_entry(&written).as_ref(),
            Ok(entry),
            "an entry reads back as itself"
        );
        for platform in Platform::ALL.into_iter().map(Some).chain([None]) {
            if let Ok(InstallPlan::Binary(plan)) = definition_for(
                entry,
                platform,
                PathFlavor::Posix,
                "/home/me/.localixd/agents",
            ) {
                let command = plan.definition.argv.args()[0].as_str();
                assert!(
                    command.starts_with(&format!("{}/", plan.dir)),
                    "{command} in {}",
                    plan.dir
                );
                assert!(plan.dir.starts_with("/home/me/.localixd/agents/"));
                assert!(!plan.dir.contains("/../") && !plan.dir.ends_with("/.."));
            }
        }
    }
}

/// `registry.cache.json`: a cache that reads writes back to text that reads the same.
pub(crate) fn registry_cache(data: &[u8]) {
    let Some(cache) = text(data).and_then(RegistryCache::parse) else {
        return;
    };
    assert_eq!(
        RegistryCache::parse(&cache.print()),
        Some(cache),
        "a cache reads back as itself"
    );
}

/// A package spec, an archive's address and its listing: a pinned spec stays as it is pinned,
/// names are names.
pub(crate) fn registry_names(data: &[u8]) {
    let Some(text) = text(data) else {
        return;
    };
    let version = |text| EntryVersion::parse(text).unwrap();
    if let Ok(pinned) = NpmPackage::pinned(text, &version("1.0.0")) {
        let spec = format!("{}@{}", pinned.name, pinned.version.as_str());
        assert_eq!(
            NpmPackage::pinned(&spec, &version("9.9.9")),
            Ok(pinned),
            "pinned once is pinned"
        );
    }
    if let Some(name) = npm_name(text) {
        assert!(is_npm_name(name));
    }
    assert!(text.starts_with(pypi_name(text)));
    drop(archive_kind(text));
    // Each line a member: a file, or a link to the rest of the line after ` -> `.
    let members: Vec<Member> = text
        .split('\n')
        .map(|line| match line.split_once(" -> ") {
            Some((name, target)) => Member {
                name: name.to_owned(),
                kind: MemberKind::Link {
                    target: target.to_owned(),
                },
            },
            None => Member {
                name: line.to_owned(),
                kind: MemberKind::File { bytes: 1 },
            },
        })
        .collect();
    if members.iter().any(|member| unsafe_name(&member.name)) {
        assert!(check_members(&members, usize::MAX, u64::MAX).is_err());
    }
    drop(check_members(&members, 100, 100));
}

/// A shim's text: every path named is absolute and through `node_modules`.
pub(crate) fn registry_shim(data: &[u8]) {
    let Some(text) = text(data) else {
        return;
    };
    for path in shim_paths(text, "/home/me/pnpm") {
        assert!(path.starts_with('/'), "{path}");
        assert!(path.contains("/node_modules/"), "{path}");
    }
}

/// The `package-lock.json` npm writes: every build named for a platform is fetched from a
/// registry, once.
pub(crate) fn registry_npm_lock(data: &[u8]) {
    let Ok(lock) = serde_json::from_slice::<serde_json::Value>(data) else {
        return;
    };
    for platform in Platform::ALL {
        let builds = builds_for(&lock, platform);
        let mut tarballs: Vec<&str> = builds.iter().map(|build| build.tarball.as_str()).collect();
        assert!(tarballs.iter().all(|tarball| tarball.starts_with("http")));
        tarballs.dedup();
        assert_eq!(tarballs.len(), builds.len(), "each tarball once");
    }
}

/// A target's property.
pub(crate) type Property = fn(&[u8]);

/// Every target, by its corpus folder's name.
pub(crate) const TARGETS: [(&str, Property); 5] = [
    ("registry_entries", registry_entries),
    ("registry_cache", registry_cache),
    ("registry_names", registry_names),
    ("registry_npm_lock", registry_npm_lock),
    ("registry_shim", registry_shim),
];
