//! An archive's members checked from its listing, before any is written (S6): at most so many,
//! no more bytes than the limit, every name inside the folder, no hard link, nothing but files,
//! folders and links, every link leading inside the folder (followed through the archive's own
//! links, as the system would), and nothing written through a link or over one.

use std::collections::BTreeMap;

use localixd_contracts::archive::{Member, MemberKind};

use super::{ArchiveError, absolute, unsafe_name};

/// How many links one target may lead through before it is taken as a loop (the system's own
/// bound on following links is of this order: 40 on Linux, 32 on macOS).
const MOST_HOPS: usize = 32;

/// A name's parts inside the archive's folder: `.` and empty parts dropped, either separator.
fn parts(name: &str) -> Vec<&str> {
    name.split(['/', '\\'])
        .filter(|part| !part.is_empty() && *part != ".")
        .collect()
}

/// Whether `part` names a device on Windows in any folder (`CON`, `NUL`, `COM1`, `LPT1`… with
/// any extension): a write to one reaches the device, not a file in the folder.
fn device(part: &str) -> bool {
    let stem = part.split('.').next().unwrap_or(part).trim_end_matches(' ');
    let upper = stem.to_ascii_uppercase();
    let numbered = |prefix: &str| {
        upper
            .strip_prefix(prefix)
            .is_some_and(|rest| matches!(rest.as_bytes(), [b'1'..=b'9']))
    };
    matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL") || numbered("COM") || numbered("LPT")
}

/// Normalizes a member path component for case-insensitive and trailing-dot/space filesystems
/// (macOS/Windows), so alias names cannot bypass link-collision checks.
fn alias(part: &str) -> String {
    part.trim_end_matches(['.', ' ']).to_ascii_lowercase()
}

/// Normalizes a sequence of path parts using [`alias`].
fn alias_path(parts: &[&str]) -> Vec<String> {
    parts.iter().map(|part| alias(part)).collect()
}

/// Where `target` leads from the folder `from`, every link of the archive on the way followed:
/// `None` when it leaves the folder, is absolute, or exhausts `hops` (a loop or symlink DAG).
fn resolve(
    from: &[String],
    target: &str,
    links: &BTreeMap<Vec<String>, String>,
    hops: &mut usize,
) -> Option<Vec<String>> {
    if absolute(target) {
        return None;
    }
    let mut at = from.to_vec();
    for part in parts(target) {
        if part == ".." {
            at.pop()?;
            continue;
        }
        at.push(alias(part));
        if let Some(next) = links.get(&at) {
            if *hops == 0 {
                return None;
            }
            *hops -= 1;
            at.pop();
            at = resolve(&at, next, links, hops)?;
        }
    }
    Some(at)
}

/// Checks `members`, the whole listing of an archive, against `entries` and `bytes` (S6).
///
/// # Errors
/// [`ArchiveError`] naming the first member refused, or the limit passed.
pub fn check_members(members: &[Member], entries: usize, bytes: u64) -> Result<(), ArchiveError> {
    if members.len() > entries {
        return Err(ArchiveError::TooMany(entries));
    }
    let mut links: BTreeMap<Vec<String>, String> = BTreeMap::new();
    let mut total = 0u64;
    for member in members {
        let name = &member.name;
        let path = parts(name);
        if unsafe_name(name) || path.is_empty() && member.kind != MemberKind::Folder {
            return Err(ArchiveError::Outside(name.clone()));
        }
        if path.iter().any(|part| device(part)) {
            return Err(ArchiveError::Device(name.clone()));
        }
        match &member.kind {
            MemberKind::Folder => {}
            MemberKind::File { bytes: size } => {
                total = total.saturating_add(*size);
                if total > bytes {
                    return Err(ArchiveError::TooLarge(bytes));
                }
            }
            MemberKind::Link { target } => {
                let key = alias_path(&path);
                if links.insert(key, target.clone()).is_some() {
                    return Err(ArchiveError::Through(name.clone()));
                }
            }
            MemberKind::HardLink { .. } => return Err(ArchiveError::HardLink(name.clone())),
            MemberKind::Other => return Err(ArchiveError::NotAFile(name.clone())),
        }
    }
    for member in members {
        let path = alias_path(&parts(&member.name));
        // A member under a link, or another member under a link's own name, is written through it.
        let under = (1..path.len()).any(|end| links.contains_key(&path[..end]));
        let over = links.contains_key(&path) && !matches!(member.kind, MemberKind::Link { .. });
        if under || over {
            return Err(ArchiveError::Through(member.name.clone()));
        }
        if let MemberKind::Link { target } = &member.kind {
            let folder = path.get(..path.len().saturating_sub(1)).unwrap_or_default();
            let mut hops = MOST_HOPS;
            if resolve(folder, target, &links, &mut hops).is_none() {
                return Err(ArchiveError::LinkOut(member.name.clone()));
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(name: &str, bytes: u64) -> Member {
        Member {
            name: name.to_owned(),
            kind: MemberKind::File { bytes },
        }
    }

    fn link(name: &str, target: &str) -> Member {
        Member {
            name: name.to_owned(),
            kind: MemberKind::Link {
                target: target.to_owned(),
            },
        }
    }

    fn refused(members: &[Member]) -> String {
        check_members(members, 100, 1000)
            .map_err(|error| error.to_string())
            .err()
            .unwrap_or_default()
    }

    #[test]
    fn files_folders_and_links_inside_are_taken() {
        let node = [
            file("bin/node", 10),
            file("lib/node_modules/npm/bin/npm-cli.js", 10),
            link("bin/npm", "../lib/node_modules/npm/bin/npm-cli.js"),
            link("bin/alias", "./node"),
            link("lib/up", ".."),
        ];
        assert_eq!(check_members(&node, 5, 20), Ok(()));
        assert_eq!(check_members(&node, 4, 20), Err(ArchiveError::TooMany(4)));
        assert_eq!(check_members(&node, 5, 19), Err(ArchiveError::TooLarge(19)));
    }

    #[test]
    fn every_way_out_is_refused_by_its_name() {
        assert!(refused(&[file("../x", 1)]).contains("outside its folder"));
        assert!(refused(&[file("/etc/x", 1)]).contains("outside its folder"));
        assert!(refused(&[file("./", 1)]).contains("outside its folder"));
        assert!(refused(&[link("a", "/etc")]).contains("link out"));
        assert!(refused(&[link("a/b", "../..")]).contains("link out"));
        assert!(refused(&[link("a", "C:\\x")]).contains("link out"));
        let hard = Member {
            name: "h".to_owned(),
            kind: MemberKind::HardLink {
                target: "bin/x".to_owned(),
            },
        };
        assert!(refused(&[hard]).contains("hard link"));
        let device = Member {
            name: "d".to_owned(),
            kind: MemberKind::Other,
        };
        assert!(refused(&[device]).contains("not a file"));
        assert!(refused(&[file("bin/CON.txt", 1)]).contains("device"));
        assert!(refused(&[file("bin/lpt1", 1)]).contains("device"));
        assert_eq!(check_members(&[file("bin/console", 1)], 1, 1), Ok(()));
    }

    #[test]
    fn a_chain_of_links_is_followed_as_the_system_would() {
        // `deep/a/b/s` leads to the folder itself; `t` then climbs one past it through `s`.
        let chain = [link("deep/a/b/s", "../../.."), link("t", "deep/a/b/s/..")];
        assert!(refused(&chain).contains("link out"));
        let looped = [link("a", "b"), link("b", "a")];
        assert!(refused(&looped).contains("link out"));
        let inside = [link("deep/a/b/s", "../../.."), link("t", "deep/a/b/s/bin")];
        assert_eq!(check_members(&inside, 10, 10), Ok(()));
    }

    #[test]
    fn nothing_is_written_through_a_link_or_over_one() {
        assert!(refused(&[link("d", "bin"), file("d/x", 1)]).contains("through a link"));
        assert!(refused(&[link("d", "bin"), file("d", 1)]).contains("through a link"));
        assert!(refused(&[link("d", "bin"), link("d", "lib")]).contains("through a link"));
        assert!(refused(&[file("d/x", 1), link("d", "bin")]).contains("through a link"));
        // Case-insensitive and trailing-dot/space aliases on macOS/Windows are caught too.
        assert!(refused(&[link("D", "bin"), file("d/x", 1)]).contains("through a link"));
        assert!(refused(&[link("d.", "bin"), file("d/x", 1)]).contains("through a link"));
        assert!(refused(&[link("d ", "bin"), link("D", "lib")]).contains("through a link"));
    }

    #[test]
    fn a_symlink_dag_hits_the_hop_budget_without_exponential_blowup() {
        // Each `l{i}` expands `l{i+1}` twice: a shared budget stops in O(MOST_HOPS), not 2^30.
        let mut dag: Vec<Member> = (0..30)
            .map(|i| link(&format!("l{i}"), &format!("l{n}/../l{n}", n = i + 1)))
            .collect();
        dag.push(file("l30/x", 1));
        assert!(refused(&dag).contains("link out"));
    }
}
