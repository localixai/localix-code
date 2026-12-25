//! npm for the adapters: `npm install --global <package>@<version>`, as the adapters' own
//! instructions install them, into npm's global folder, else into the daemon's own
//! (`node::prefix`) when that one cannot be written; and the version of an adapter's package a
//! command runs from, read from the `package.json` above it, so one left behind is upgraded.

use std::collections::BTreeMap;
use std::path::Path;

use localixd_files::bounded::READ_DEADLINE;
use localixd_fs::builds;
use localixd_process::Program;

use crate::install::Limits;
use crate::install::ahead::Ahead;
use crate::progress::Progress;

/// How many folders above a command its package is looked for in (`dist/index.js`, `bin/run`).
const PACKAGE_DEPTH: usize = 4;
/// The most of a `package.json` read.
const MANIFEST_MAX_BYTES: u64 = 1024 * 1024;
/// What a failure is called when npm says nothing, with how it ended after it.
const SILENT: &str = "npm ended";

/// `npm install -g spec`, into npm's global folder, else into the daemon's own; the builds for
/// this machine downloaded ahead of it and counted by `progress`. Where npm could not even resolve
/// it, the install says why.
pub(super) async fn global(
    npm: &Path,
    spec: &str,
    home: &Path,
    env: &BTreeMap<String, String>,
    progress: &Progress,
) -> Result<(), String> {
    let _said_by_the_install = ahead(npm, spec, home, env, progress).await;
    let Err(first) = run(npm, spec, None, env).await else {
        return Ok(());
    };
    let own = crate::node::prefix(home);
    run(npm, spec, Some(&own), env)
        .await
        .map_err(|second| format!("{first}; then {second}"))
}

/// What `spec` brings for this machine put into npm's cache ([`Ahead`]). A global install writes no
/// lock, so npm resolves `spec` once for a folder of the daemon's own, gone when this ends.
async fn ahead(
    npm: &Path,
    spec: &str,
    home: &Path,
    env: &BTreeMap<String, String>,
    progress: &Progress,
) -> Result<(), String> {
    let work = builds::fresh_folder(home, ".npm-").map_err(|error| error.to_string())?;
    let ahead = Ahead {
        npm,
        env,
        folder: &work,
        work: &work,
        limit: Limits::default().download,
        silent: SILENT,
    };
    let args = [
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
        "--no-update-notifier",
        "--package-lock=true",
        spec,
    ];
    // npm takes the nearest folder with one as the package it installs for: this one.
    let fetched = match std::fs::write(work.join("package.json"), "{\"private\":true}") {
        Ok(()) => ahead.fetch(&args, progress).await,
        Err(error) => Err(error.to_string()),
    };
    builds::remove_all(&work);
    fetched
}

/// One `npm install -g`, its last lines on a failure.
async fn run(
    npm: &Path,
    spec: &str,
    prefix: Option<&Path>,
    env: &BTreeMap<String, String>,
) -> Result<(), String> {
    let mut args = vec![
        "install".to_owned(),
        "--global".to_owned(),
        "--no-audit".to_owned(),
        "--no-fund".to_owned(),
        "--no-update-notifier".to_owned(),
    ];
    if let Some(prefix) = prefix {
        args.push(format!("--prefix={}", prefix.display()));
    }
    args.push(spec.to_owned());
    crate::install::npm::run(Program::new(npm).args(&args), env, SILENT).await
}

/// The version of npm package `package` that `command` runs from: the first `package.json` of
/// that name above its real file; none when it runs from no such package.
pub(super) async fn package_version(command: &Path, package: &str) -> Option<String> {
    let (command, package) = (command.to_owned(), package.to_owned());
    localixd_fs::bounded(READ_DEADLINE, move || Ok(read_version(&command, &package)))
        .await
        .ok()
        .flatten()
}

fn read_version(command: &Path, package: &str) -> Option<String> {
    let real = std::fs::canonicalize(command).ok()?;
    real.ancestors()
        .skip(1)
        .take(PACKAGE_DEPTH)
        .find_map(|folder| {
            let manifest = folder.join("package.json");
            let size = std::fs::metadata(&manifest).ok()?.len();
            if size > MANIFEST_MAX_BYTES {
                return None;
            }
            let fields: serde_json::Value =
                serde_json::from_slice(&std::fs::read(&manifest).ok()?).ok()?;
            (fields.get("name")?.as_str()? == package)
                .then(|| fields.get("version")?.as_str().map(str::to_owned))
                .flatten()
        })
}

// npm on Windows puts a `.cmd` file on PATH, not a link: the link is a Unix case.
#[cfg(test)]
#[cfg(unix)]
mod tests {
    use super::read_version;

    #[test]
    fn reads_the_version_of_the_package_a_command_runs_from() {
        let root = tempfile::tempdir().unwrap();
        let package = root.path().join("lib/node_modules/@s/a");
        std::fs::create_dir_all(package.join("dist")).unwrap();
        std::fs::write(package.join("dist/index.js"), "").unwrap();
        let manifest = r#"{"name":"@s/a","version":"1.2.3"}"#;
        std::fs::write(package.join("package.json"), manifest).unwrap();
        std::fs::create_dir(root.path().join("bin")).unwrap();
        let link = root.path().join("bin/a");
        std::os::unix::fs::symlink("../lib/node_modules/@s/a/dist/index.js", &link).unwrap();
        assert_eq!(read_version(&link, "@s/a").as_deref(), Some("1.2.3"));
        assert_eq!(read_version(&link, "@s/b"), None, "another package");
        assert_eq!(read_version(&root.path().join("bin/none"), "@s/a"), None);
    }
}
