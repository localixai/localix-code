//! The workspace as cargo resolves it (`cargo metadata`): its members, their dependencies and the
//! whole graph, so a rule reads what the build uses, not a guess from the manifests' text.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::Value;

use crate::map::{CRATES, Layer, dir_of};

/// One workspace member.
pub(crate) struct Member {
    pub(crate) name: String,
    pub(crate) id: String,
    pub(crate) dir: PathBuf,
}

/// The workspace with the crate map in place, or the test fails saying what is missing. A crate
/// of `new` (added by this loop) may still be missing: `arch_members_are_the_crate_map` alone
/// waits for it.
pub(crate) fn checked(root: &Path, new: &[&str]) -> Workspace {
    let ws = load(root).unwrap_or_else(|e| panic!("the workspace: {e}"));
    let wrong: Vec<String> = ws
        .map_differences()
        .into_iter()
        .filter(|d| !new.iter().any(|c| *d == missing(c)))
        .collect();
    assert!(
        wrong.is_empty(),
        "LS-ARCH-1, the crate map of AGENTS.md is not in place: {wrong:#?}"
    );
    ws
}

/// What `map_differences` says of a crate of the map that is not a member.
pub(crate) fn missing(name: &str) -> String {
    format!("crate `{name}` of the map is not a workspace member")
}

/// The resolved workspace.
pub(crate) struct Workspace {
    pub(crate) root: PathBuf,
    pub(crate) members: Vec<Member>,
    packages: BTreeMap<String, Value>,
    /// Package id to the ids it depends on with a normal (not dev, not build) edge.
    normal: BTreeMap<String, Vec<String>>,
}

fn metadata(root: &Path) -> Result<Value, String> {
    let cargo = option_env!("CARGO").unwrap_or("cargo");
    let out = Command::new(cargo)
        .args(["metadata", "--format-version", "1", "--manifest-path"])
        .arg(root.join("Cargo.toml"))
        .output()
        .map_err(|e| format!("cargo metadata did not start: {e}"))?;
    if !out.status.success() {
        let text = String::from_utf8_lossy(&out.stderr).into_owned();
        return Err(format!("cargo metadata failed:\n{text}"));
    }
    serde_json::from_slice(&out.stdout).map_err(|e| format!("cargo metadata output: {e}"))
}

fn text(v: &Value, key: &str) -> String {
    v.get(key)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned()
}

fn list<'a>(v: &'a Value, key: &str) -> &'a [Value] {
    v.get(key)
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

fn is_normal_edge(dep: &Value) -> bool {
    list(dep, "dep_kinds")
        .iter()
        .any(|k| k.get("kind").is_none_or(Value::is_null))
}

fn graph(meta: &Value) -> BTreeMap<String, Vec<String>> {
    let nodes = meta.get("resolve").map_or(&[][..], |r| list(r, "nodes"));
    nodes
        .iter()
        .map(|node| {
            let deps = list(node, "deps")
                .iter()
                .filter(|d| is_normal_edge(d))
                .map(|d| text(d, "pkg"))
                .collect();
            (text(node, "id"), deps)
        })
        .collect()
}

/// Reads the workspace; fails with what cargo said when it cannot be resolved.
pub(crate) fn load(root: &Path) -> Result<Workspace, String> {
    let meta = metadata(root)?;
    let packages: BTreeMap<String, Value> = list(&meta, "packages")
        .iter()
        .map(|p| (text(p, "id"), p.clone()))
        .collect();
    let ws_root = PathBuf::from(text(&meta, "workspace_root"));
    let members = list(&meta, "workspace_members")
        .iter()
        .filter_map(Value::as_str)
        .filter_map(|id| packages.get(id))
        .map(|p| Member {
            name: text(p, "name"),
            id: text(p, "id"),
            dir: PathBuf::from(text(p, "manifest_path"))
                .parent()
                .map_or_default(Path::to_path_buf),
        })
        .collect();
    Ok(Workspace {
        root: ws_root,
        members,
        packages,
        normal: graph(&meta),
    })
}

impl Workspace {
    /// What differs between the members and the crate map; empty when the map is in place.
    pub(crate) fn map_differences(&self) -> Vec<String> {
        let mut wrong = Vec::new();
        for m in &self.members {
            let Some((name, layer, _)) = CRATES.iter().find(|(n, _, _)| *n == m.name) else {
                wrong.push(format!("member `{}` is not in CRATES (LS-ARCH-1)", m.name));
                continue;
            };
            let want = self.root.join(dir_of(name, *layer));
            if m.dir != want {
                wrong.push(format!(
                    "`{}` lives at {}, not {}",
                    m.name,
                    m.dir.display(),
                    want.display()
                ));
            }
        }
        for (name, _, _) in CRATES {
            if !self.members.iter().any(|m| m.name == *name) {
                wrong.push(missing(name));
            }
        }
        wrong
    }

    /// The members with their layer, once the map is in place.
    pub(crate) fn layered(&self) -> Vec<(&Member, Layer, &'static [&'static str])> {
        self.members
            .iter()
            .filter_map(|m| {
                CRATES
                    .iter()
                    .find(|(n, _, _)| *n == m.name)
                    .map(|(_, layer, allowed)| (m, *layer, *allowed))
            })
            .collect()
    }

    /// The workspace crates a member's normal and build dependencies name.
    pub(crate) fn workspace_deps(&self, member: &Member) -> Vec<String> {
        let names: BTreeSet<&str> = self.members.iter().map(|m| m.name.as_str()).collect();
        let Some(pkg) = self.packages.get(&member.id) else {
            return Vec::new();
        };
        list(pkg, "dependencies")
            .iter()
            .filter(|d| text(d, "kind") != "dev")
            .map(|d| text(d, "name"))
            .filter(|n| names.contains(n.as_str()))
            .collect()
    }

    /// Every package a member reaches through normal edges, by name, with the path that reaches it.
    pub(crate) fn reach(&self, member: &Member) -> Vec<(String, String)> {
        let mut seen: BTreeSet<String> = BTreeSet::new();
        let mut out = Vec::new();
        let mut stack = vec![(member.id.clone(), member.name.clone())];
        while let Some((id, path)) = stack.pop() {
            for dep in self.normal.get(&id).map_or(&[][..], Vec::as_slice) {
                if !seen.insert(dep.clone()) {
                    continue;
                }
                let name = self.name_of(dep);
                let next = format!("{path} -> {name}");
                out.push((name, next.clone()));
                stack.push((dep.clone(), next));
            }
        }
        out
    }

    fn name_of(&self, id: &str) -> String {
        self.packages.get(id).map_or_default(|p| text(p, "name"))
    }
}
