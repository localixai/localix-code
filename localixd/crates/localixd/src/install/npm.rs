//! One run of `npm`, as every install of the daemon's makes it ([`run`]). And the dependencies of
//! an npm package installed beside it by the person's own `npm`, in the work folder before the
//! build is put in place, so a refusal leaves nothing. npm reads each dependency's tarball from the
//! registry the package came from and checks it against the integrity that registry's metadata
//! gives, the builds for this machine from npm's cache, where the daemon put them (`ahead.rs`); no
//! install script runs (`--ignore-scripts`), no development dependency is taken, and the
//! `package-lock.json` npm writes stays beside the package as the record of what was installed. The
//! tree it leaves is held to the same checks as an unpacked archive: nothing outside it, no hard
//! link, no more than the limit.

use std::collections::BTreeMap;
use std::path::Path;
use std::time::Duration;

use localixd_fs::builds;
use localixd_os::{Native, Places as _};
use localixd_process::{Ended, Exit, Program, Run};
use localixd_registry::npm::NpmDependencies;

use super::ahead::Ahead;
use super::{InstallError, Limits};
use crate::progress::Progress;

/// How long one `npm install` may take: a large tree over a slow line.
pub(super) const NPM_DEADLINE: Duration = Duration::from_secs(600);
/// The most of npm's output kept: it says what it did, and its last lines on a failure.
const NPM_OUTPUT_BYTES: usize = 1024 * 1024;
/// What npm is given of the daemon's environment: where commands are and the proxies; with the
/// variables naming the home its cache and configuration are under (the system's,
/// `localixd_os::Places::home_variables`, R6) and the person's own `npm_config_*` ([`passed`]).
const PASSED: [&str; 7] = [
    "PATH",
    "http_proxy",
    "https_proxy",
    "no_proxy",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "NO_PROXY",
];

/// Whether npm is given the daemon's variable `name`.
fn passed(name: &str) -> bool {
    PASSED.contains(&name)
        || Native::home_variables().contains(&name)
        || name.starts_with("npm_config_")
}

/// Runs `npm`, given what it may have of `env` ([`passed`]).
///
/// # Errors
/// Why npm could not start; else the last lines it wrote, or, when it wrote none, `silent` and how
/// it ended.
pub(crate) async fn run(
    npm: Program,
    env: &BTreeMap<String, String>,
    silent: &str,
) -> Result<(), String> {
    let passed = env
        .iter()
        .filter_map(|(name, value)| passed(name).then_some((name.as_str(), value.as_str())));
    let run = Run::new(npm.env(passed))
        .limit(NPM_OUTPUT_BYTES)
        .errors(4096)
        .deadline(NPM_DEADLINE);
    let output = localixd_process::run(&run)
        .await
        .map_err(|error| error.to_string())?;
    if output.ended == Ended::Exit(Exit::Code(0)) {
        return Ok(());
    }
    let said = String::from_utf8_lossy(&output.stderr);
    let lines: Vec<&str> = said.trim().lines().collect();
    let last = lines
        .get(lines.len().saturating_sub(3)..)
        .unwrap_or_default()
        .join("; ");
    Err(if last.is_empty() {
        format!("{silent} {:?}", output.ended)
    } else {
        last
    })
}

/// Runs `npm install` for `dependencies` in their folder under `out`, the builds for this machine
/// downloaded ahead of it into `work` and counted by `progress`, then checks the tree.
///
/// # Errors
/// [`InstallError::Npm`] when npm cannot start, fails (an integrity that differs, a dependency
/// not found) or passes its deadline; [`InstallError::Unpacked`] when the tree leaves its folder
/// or grows past the limit.
pub(super) async fn install_dependencies(
    dependencies: &NpmDependencies,
    (work, out): (&Path, &Path),
    limits: Limits,
    env: &BTreeMap<String, String>,
    progress: &Progress,
) -> Result<(), InstallError> {
    let registry = format!("--registry={}/", dependencies.registry);
    let args = [
        "--ignore-scripts",
        "--omit=dev",
        "--no-audit",
        "--no-fund",
        "--no-update-notifier",
        "--package-lock=true",
        registry.as_str(),
    ];
    let folder = out.join(dependencies.folder);
    let ahead = Ahead {
        npm: Path::new("npm"),
        env,
        folder: &folder,
        work,
        limit: limits.download,
        silent: "exit",
    };
    let ahead = ahead.fetch(&args, progress).await;
    ahead.map_err(InstallError::Npm)?;
    let program = Program::new("npm")
        .args(["install"].iter().chain(&args))
        .cwd(&folder);
    let installed = run(program, env, "exit");
    progress
        .step("Installing its npm dependencies", installed)
        .await
        .map_err(InstallError::Npm)?;
    let root = out.to_owned();
    tokio::task::spawn_blocking(move || builds::contained_in(&root, limits.bytes))
        .await
        .map_err(|stopped| InstallError::Npm(stopped.to_string()))??;
    Ok(())
}
