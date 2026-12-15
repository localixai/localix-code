//! Tests of a localixd release installed: the signers line, the names, and a release laid out in
//! a folder and signed with a throwaway key, installed from there and refused when it is not the
//! key's or not the file that was signed. The key is a throwaway one made under the test's own
//! temporary folder.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::path::{Path, PathBuf};
use std::time::Duration;

use super::*;
use crate::platform::macos::keeper::run::{self, tests::folder};

/// How long a tool a test runs may take.
const MOST: Duration = Duration::from_secs(30);

/// The system a test release is made for.
pub(crate) const SYSTEM: &str = "test-arm64";

/// A throwaway ed25519 key made in `dir`: its private file and its public line.
pub(crate) fn key(dir: &Path) -> (PathBuf, String) {
    let private = dir.join("release-key");
    let mut made = tool("ssh-keygen");
    made.args(["-q", "-t", "ed25519", "-N", "", "-C", "test", "-f"])
        .arg(&private);
    run::within(made, MOST, &|| {}).unwrap();
    let public = std::fs::read_to_string(private.with_extension("pub")).unwrap();
    let mut words = public.split_whitespace();
    let line = format!("{} {}", words.next().unwrap(), words.next().unwrap());
    (private, line)
}

/// localixd `version` published under `dir/releases` as a release is, signed with `private`:
/// `latest`, and `<version>/` with SHA256SUMS, its signature and the gzipped executable, which
/// says `says` to `--version`. Answers the releases' address.
pub(crate) fn published(dir: &Path, version: &str, says: &str, private: &Path) -> String {
    let releases = dir.join("releases");
    let base = releases.join(version);
    std::fs::create_dir_all(&base).unwrap();
    std::fs::write(releases.join("latest"), format!("{version}\n")).unwrap();
    let program = base.join("localixd");
    std::fs::write(&program, format!("#!/bin/sh\necho {says}\n")).unwrap();
    let name = format!("localixd-{version}-{SYSTEM}.gz");
    let packed = std::fs::File::create(base.join(&name)).unwrap();
    let mut zipped = tool("gzip");
    zipped.arg("-c").arg(&program);
    run::within_into(zipped, packed.into(), MOST, &|| {}).unwrap();
    std::fs::remove_file(&program).unwrap();
    let sum = sha256(&base.join(&name)).unwrap();
    std::fs::write(base.join("SHA256SUMS"), format!("{sum}  {name}\n")).unwrap();
    let mut signed = tool("ssh-keygen");
    signed
        .args(["-q", "-Y", "sign", "-n", NAMESPACE, "-f"])
        .arg(private)
        .arg(base.join("SHA256SUMS"));
    run::within(signed, MOST, &|| {}).unwrap();
    format!("file://{}", releases.display())
}

#[test]
fn the_signers_line_trusts_the_key_for_the_release_namespace_alone() {
    assert_eq!(
        signers("ssh-ed25519 AAAA\n"),
        "localixd-release namespaces=\"localixd-release\" ssh-ed25519 AAAA\n"
    );
}

#[test]
fn a_release_names_each_system_as_its_installer_does() {
    assert_eq!(system("macos", "aarch64"), Some("darwin-arm64"));
    assert_eq!(system("linux", "x86_64"), Some("linux-x64"));
    assert_eq!(system("windows", "x86_64"), None);
    assert_eq!(
        archive(Version(0, 1, 0), "darwin-arm64"),
        "localixd-0.1.0-darwin-arm64.gz"
    );
}

#[test]
fn a_signed_release_is_installed_and_one_signed_by_another_key_is_refused() {
    let dir = folder("localixd-install");
    let (private, public) = key(&dir);
    let releases = published(&dir, "0.1.0", "0.1.0", &private);
    let bins = dir.join("home/.localixd/bin");
    std::fs::create_dir_all(&bins).unwrap();
    assert_eq!(latest(&releases, &bins), Ok(Version(0, 1, 0)));
    let source = Source {
        releases: &releases,
        key: &public,
        system: SYSTEM,
    };
    let placed = install(&source, Version(0, 1, 0), &bins).unwrap();
    assert_eq!(placed, bins.join("localixd-0.1.0"));
    assert_eq!(
        find::said(&find::asked(&placed, None).unwrap()),
        Some(Version(0, 1, 0))
    );
    // Nothing of the work is left beside it.
    assert_eq!(std::fs::read_dir(&bins).unwrap().count(), 1);
    let other = dir.join("other");
    std::fs::create_dir_all(&other).unwrap();
    let (_, stranger) = key(&other);
    let refused = Source {
        key: &stranger,
        ..source
    };
    let why = install(&refused, Version(0, 1, 0), &bins).unwrap_err();
    assert!(why.contains("not the release key's"), "{why}");
    // A system the release has no build for.
    let none = Source {
        system: "plan9-mips",
        ..refused
    };
    let why = install(
        &Source {
            key: &public,
            ..none
        },
        Version(0, 1, 0),
        &bins,
    )
    .unwrap_err();
    assert!(why.contains("no build for plan9-mips"), "{why}");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_release_whose_program_says_another_version_is_refused() {
    let dir = folder("localixd-says");
    let (private, public) = key(&dir);
    let releases = published(&dir, "0.2.0", "0.1.9", &private);
    let bins = dir.join("bins");
    std::fs::create_dir_all(&bins).unwrap();
    let source = Source {
        releases: &releases,
        key: &public,
        system: SYSTEM,
    };
    let why = install(&source, Version(0, 2, 0), &bins).unwrap_err();
    assert_eq!(why, "localixd 0.2.0 does not run here");
    assert_eq!(std::fs::read_dir(&bins).unwrap().count(), 0);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn only_a_link_into_the_home_is_pointed_anew_and_one_copy_before_is_kept() {
    let dir = folder("localixd-relink");
    let bins = dir.join("home/.localixd/bin");
    std::fs::create_dir_all(&bins).unwrap();
    for version in ["0.1.0", "0.1.1", "0.1.2"] {
        std::fs::write(bins.join(format!("localixd-{version}")), "").unwrap();
    }
    let link = dir.join("home/.local/bin/localixd");
    std::fs::create_dir_all(link.parent().unwrap()).unwrap();
    std::os::unix::fs::symlink(bins.join("localixd-0.1.1"), &link).unwrap();
    let new = bins.join("localixd-0.1.2");
    let before = relink(&link, &bins, &new).unwrap();
    assert_eq!(before, bins.join("localixd-0.1.1"));
    assert_eq!(std::fs::read_link(&link).unwrap(), new);
    prune(&bins, &[&new, &before]);
    let mut left: Vec<_> = find::installed(&bins).into_iter().map(|(v, _)| v).collect();
    left.sort();
    assert_eq!(left, vec![Version(0, 1, 1), Version(0, 1, 2)]);
    // A file of the person's own there is theirs.
    std::fs::remove_file(&link).unwrap();
    std::fs::write(&link, "mine").unwrap();
    assert_eq!(relink(&link, &bins, &new), None);
    assert_eq!(std::fs::read_to_string(&link).unwrap(), "mine");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn the_homes_own_link_points_at_the_copy_and_moves_to_the_next() {
    let dir = folder("localixd-own-link");
    let bins = dir.join("home/.localixd/bin");
    std::fs::create_dir_all(&bins).unwrap();
    for version in ["0.1.0", "0.1.1"] {
        std::fs::write(bins.join(format!("localixd-{version}")), "").unwrap();
    }
    let link = find::own_link(&bins);
    point(&bins, &bins.join("localixd-0.1.0")).unwrap();
    // A name in its own folder: the home may move.
    assert_eq!(
        std::fs::read_link(&link).unwrap(),
        Path::new("localixd-0.1.0")
    );
    point(&bins, &bins.join("localixd-0.1.1")).unwrap();
    assert_eq!(
        std::fs::read_link(&link).unwrap(),
        Path::new("localixd-0.1.1")
    );
    // The link is no copy: pruning leaves it, and it is never a version of its own.
    prune(&bins, &[&bins.join("localixd-0.1.1")]);
    assert!(link.is_file());
    assert_eq!(find::installed(&bins).len(), 1);
    std::fs::remove_dir_all(&dir).unwrap();
}

/// A folder of the same name where the copy goes (left by hand, never by an install) is no copy:
/// the install says so plainly, and nothing of its work is left beside it.
#[test]
fn a_folder_where_the_copy_goes_is_refused_with_a_reason_and_no_work_left() {
    let dir = folder("localixd-folder-in-place");
    let (private, public) = key(&dir);
    let releases = published(&dir, "0.1.0", "0.1.0", &private);
    let bins = dir.join("home/.localixd/bin");
    std::fs::create_dir_all(bins.join("localixd-0.1.0/x")).unwrap();
    let source = Source {
        releases: &releases,
        key: &public,
        system: SYSTEM,
    };
    let why = install(&source, Version(0, 1, 0), &bins).unwrap_err();
    assert_eq!(
        why,
        format!(
            "{} is a folder, not a copy of localixd: remove it, then try again",
            bins.join("localixd-0.1.0").display()
        )
    );
    let left: Vec<_> = std::fs::read_dir(&bins)
        .unwrap()
        .filter_map(Result::ok)
        .collect();
    assert_eq!(left.len(), 1);
    std::fs::remove_dir_all(&dir).unwrap();
}
