//! A read-only snapshot of the project's checkout, taken off the window thread on request.

use std::{collections::BTreeMap, path::Path, time::Duration};

use serde::Serialize;

use super::{Cmd, On};

#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub(in crate::browser) struct Status {
    branch: String,
    changed: usize,
    entries: Vec<Entry>,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
struct Entry {
    path: String,
    code: String,
    picture: &'static str,
}

fn parse(text: &str, prefix: &str) -> Status {
    let mut status = Status::default();
    let mut records = text.split('\0');
    while let Some(line) = records.next() {
        if let Some(branch) = line.strip_prefix("# branch.head ") {
            status.branch = if branch == "(detached)" {
                "Detached HEAD".into()
            } else {
                branch.to_string()
            };
        } else if let Some(entry) = entry(line, prefix) {
            status.changed += 1;
            if status.entries.len() < 500 {
                status.entries.push(entry);
            }
        }
        // A rename's old path is a separate record, even outside the project prefix.
        if line.starts_with("2 ") {
            records.next();
        }
    }
    status
}

fn entry(record: &str, prefix: &str) -> Option<Entry> {
    let fields = match record.as_bytes().first()? {
        b'1' => 9,
        b'2' => 10,
        b'u' => 11,
        b'?' => 2,
        _ => return None,
    };
    let mut parts = record.splitn(fields, ' ');
    let kind = parts.next()?;
    let value = parts.next()?;
    let (path, code) = if fields == 2 {
        (value, "?".into())
    } else {
        let path = parts.nth(fields - 3)?;
        let code = if kind == "u" {
            "U".into()
        } else {
            value.replace('.', "")
        };
        (path, code)
    };
    let path = path.strip_prefix(prefix)?;
    Some(Entry {
        path: path.into(),
        code,
        picture: crate::browser::file_icons::of(path.rsplit('/').next().unwrap_or(path)),
    })
}

fn status(folder: &Path) -> Option<Status> {
    let path = crate::agents::login_path()?;
    let git = crate::agents::which("git", &path)?;
    let root = folder.to_str()?;
    let prefix = crate::agents::run(
        &git,
        &["-C", root, "rev-parse", "--show-prefix"],
        &path,
        &BTreeMap::new(),
        Duration::from_secs(3),
    )
    .ok()?;
    if !prefix.ok {
        return None;
    }
    let args = [
        "--no-optional-locks",
        "-c",
        "core.fsmonitor=false",
        "-C",
        root,
        "status",
        "--porcelain=v2",
        "--branch",
        "-z",
        "--untracked-files=all",
        "--",
        ".",
    ];
    let got =
        crate::agents::run(&git, &args, &path, &BTreeMap::new(), Duration::from_secs(3)).ok()?;
    got.ok.then(|| {
        parse(
            &got.out,
            prefix.out.strip_suffix('\n').unwrap_or(&prefix.out),
        )
    })
}

impl On<'_> {
    pub(super) fn refresh_git(&self) {
        let Some(open) = self.deck.as_ref() else {
            return;
        };
        let project = open.shown_project(self.shared);
        let folder = crate::lock(&self.shared.places)
            .iter()
            .find(|place| place.key == project)
            .map(|place| place.folder.clone());
        let Some(folder) = folder else {
            open.tell_git(&project, &serde_json::Value::Null);
            return;
        };
        let proxy = self.proxy.clone();
        let _ = std::thread::Builder::new()
            .name("desk-git".into())
            .spawn(move || {
                let found = status(&folder);
                let _ = proxy.send_event(Cmd::Git(project, found));
            });
    }
}

#[cfg(test)]
#[path = "host_git_tests.rs"]
mod tests;
