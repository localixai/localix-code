//! A read-only Git comparison in a document panel of the current work session.

use std::{
    collections::BTreeMap,
    path::{Component, Path},
    sync::Arc,
    time::Duration,
};

use serde_json::{Value, json};

use crate::kind::{About, Kind, Said, Tab};

pub(crate) static ABOUT: About = About {
    id: "git-diff",
    letter: 'g',
    title: "Git Diff",
    holds: "Staged and working tree changes",
    glyph: "M3 4h5M5.5 1.5v5M3 12h5M11 2.5v11",
    fields: &[],
    guide: "Read staged and working tree changes. Pick a changed file in the Git sidebar.",
    instead: "Pick a changed file in the Git sidebar.",
    closed: "The Git comparison was closed.",
    keys: "",
    document: true,
};

pub(crate) struct Diff;

impl Kind for Diff {
    fn about(&self) -> &'static About {
        &ABOUT
    }
    fn page(&self, title: &str) -> String {
        self.page_for(title, &Value::Null)
    }
    fn title_for(&self, data: &Value) -> String {
        data["path"]
            .as_str()
            .and_then(|path| Path::new(path).file_name()?.to_str())
            .map_or_else(
                || ABOUT.title.into(),
                |name| {
                    let name: String = name.chars().filter(|c| !c.is_control()).take(96).collect();
                    format!("{name} · Diff")
                },
            )
    }
    fn page_for(&self, title: &str, data: &Value) -> String {
        let page = crate::page::bundled(
            "git-diff",
            title,
            include_str!("git_diff/page.css"),
            include_str!("git_diff/diff.bundle.js"),
            include_str!("git_diff/diff.sha384"),
        );
        let model = crate::page::escaped(&crate::page::json(data));
        page.replacen(
            "<div id=\"git-diff\"></div>",
            &format!("<div id=\"git-diff\" data-model=\"{model}\"></div>"),
            1,
        )
    }
    fn loaded(&self, _: &Arc<dyn Tab>) {}
    fn call(&self, _: &Value, _: &Arc<dyn Tab>) -> Result<Said, String> {
        Err(ABOUT.instead.into())
    }
    fn posted(&self, _: &str, _: &Arc<dyn Tab>) {}
    fn text(&self) -> String {
        ABOUT.holds.into()
    }
    fn summary(&self) -> String {
        ABOUT.holds.into()
    }
}

fn relative(path: &Path) -> bool {
    !path.as_os_str().is_empty()
        && path
            .components()
            .all(|part| matches!(part, Component::Normal(_)))
}

pub(crate) fn read(root: &Path, path: &str) -> Value {
    match changes(root, path) {
        Ok(sections) => json!({ "path": path, "sections": sections }),
        Err(error) => json!({ "path": path, "error": error }),
    }
}

fn changes(root: &Path, path: &str) -> Result<Vec<(&'static str, String)>, String> {
    if !relative(Path::new(path)) {
        return Err("This path is not inside the project.".into());
    }
    let folder = root.to_str().ok_or("The project path is not text.")?;
    let login = crate::agents::login_path().ok_or("Git is not available.")?;
    let git = crate::agents::which("git", &login).ok_or("Git is not available.")?;
    let run = |args: &[&str]| {
        let mut all = vec![
            "--no-optional-locks",
            "--literal-pathspecs",
            "-c",
            "core.fsmonitor=false",
            "-C",
            folder,
        ];
        all.extend_from_slice(args);
        crate::agents::run(&git, &all, &login, &BTreeMap::new(), Duration::from_secs(3))
            .map_err(|_why| "Git did not finish reading the comparison.".to_string())
    };
    let mut sections = Vec::new();
    for (name, staged) in [("Staged", true), ("Working Tree", false)] {
        let mut args = vec![
            "diff",
            "--no-ext-diff",
            "--no-textconv",
            "--no-color",
            "--relative",
        ];
        if staged {
            args.push("--cached");
        }
        args.extend(["--", path]);
        let result = run(&args)?;
        if !result.ok {
            return Err("Git could not read the comparison for this file.".into());
        }
        if !result.out.is_empty() {
            sections.push((name, result.out));
        }
    }
    if sections.is_empty()
        && run(&[
            "ls-files",
            "--others",
            "--exclude-standard",
            "--error-unmatch",
            "--",
            path,
        ])
        .is_ok_and(|found| found.ok && !found.out.is_empty())
    {
        let full = root.join(path);
        let parent_inside = full
            .parent()
            .and_then(|p| p.canonicalize().ok())
            .is_some_and(|p| p.starts_with(root));
        if parent_inside && full.symlink_metadata().is_ok_and(|meta| !meta.is_dir()) {
            // --no-index reports a difference with exit status 1.
            let new = run(&[
                "diff",
                "--no-index",
                "--no-ext-diff",
                "--no-textconv",
                "--no-color",
                "--",
                "/dev/null",
                path,
            ])?;
            if new.out.starts_with("diff --git ") {
                sections.push(("Untracked", new.out));
            }
        }
    }
    if sections.iter().map(|(_, text)| text.len()).sum::<usize>() > 512 * 1024 {
        return Err("This comparison is too large to show here.".into());
    }
    Ok(sections)
}

#[cfg(test)]
#[path = "git_diff_tests.rs"]
mod tests;
