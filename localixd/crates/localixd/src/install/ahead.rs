//! What an npm package brings for this machine, downloaded by the daemon before npm asks for it. A
//! package that ships a program names one package per platform, and npm, which downloads the one
//! that fits, says nothing of its bytes; so the daemon asks npm what it would install (its lock,
//! [`localixd_registry::npm_lock`]), downloads those builds itself, each pinned to the lock's
//! SHA-512 and counted as it comes, and gives them to npm's own cache (`npm cache add`). npm then
//! installs as ever and takes them from there by the same digest, which it checks again.
//!
//! It only saves npm a download, so nothing depends on it: a build the daemon could not download
//! (a registry that asks for the person's own sign-in, say) is npm's to download, and its bytes
//! are then not counted.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use localixd_http::{Client, HttpError, Pinned};
use localixd_process::Program;
use localixd_registry::npm_lock::{LOCK_MAX_BYTES, LockedBuild, builds_for};

use super::npm::{NPM_DEADLINE, run};
use crate::platform::this_platform;
use crate::progress::Progress;

/// The most builds downloaded ahead, all at once: a package has one or a few, and of one with more
/// npm downloads them all.
const BUILDS_MAX: usize = 16;

/// An npm install about to run: which npm, in what environment, in the folder of the package it
/// installs for.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Ahead<'a> {
    /// The npm to run.
    pub(crate) npm: &'a Path,
    /// The daemon's environment.
    pub(crate) env: &'a BTreeMap<String, String>,
    /// A folder with a `package.json`, where npm writes its lock.
    pub(crate) folder: &'a Path,
    /// A folder of the daemon's own the builds are downloaded to.
    pub(crate) work: &'a Path,
    /// The most one build may be, in bytes.
    pub(crate) limit: u64,
    /// What a failure of npm's is called when it says nothing ([`run`]).
    pub(crate) silent: &'a str,
}

impl Ahead<'_> {
    /// Resolves what npm installs with `args` (its lock is left in the folder, and npm installs by
    /// it), and puts the builds for this machine into npm's cache.
    ///
    /// # Errors
    /// Why npm could not resolve it, in its own last lines: the install would fail so too.
    pub(crate) async fn fetch(self, args: &[&str], progress: &Progress) -> Result<(), String> {
        let resolving = ["install", "--package-lock-only"].iter().chain(args);
        let resolved = self.npm(resolving);
        progress.step("Finding what it needs", resolved).await?;
        let builds = self.builds().await;
        if builds.is_empty() || builds.len() > BUILDS_MAX {
            return Ok(());
        }
        if self.cached(&builds, progress).await.is_err() {
            // The step that failed is told as failed; npm says why if it cannot download it either.
            progress.uncounted();
        }
        Ok(())
    }

    async fn npm<S: AsRef<std::ffi::OsStr>>(
        self,
        args: impl Iterator<Item = S>,
    ) -> Result<(), String> {
        let program = Program::new(self.npm).args(args).cwd(self.folder);
        run(program, self.env, self.silent).await
    }

    /// The builds for this machine in the lock npm wrote; none when it wrote none that reads.
    async fn builds(self) -> Vec<LockedBuild> {
        let lock = self.folder.join("package-lock.json");
        let read = tokio::task::spawn_blocking(move || {
            let small = std::fs::metadata(&lock).ok()?.len() <= LOCK_MAX_BYTES;
            let text = small.then(|| std::fs::read(&lock).ok()).flatten()?;
            serde_json::from_slice::<serde_json::Value>(&text).ok()
        });
        match (read.await, this_platform()) {
            (Ok(Some(lock)), Some(platform)) => builds_for(&lock, platform),
            (Ok(_) | Err(_), _) => Vec::new(),
        }
    }

    /// `builds` downloaded side by side, so their size is known as they begin, and added to npm's
    /// cache; the files are gone however it ends.
    async fn cached(self, builds: &[LockedBuild], progress: &Progress) -> Result<(), String> {
        let files: Vec<PathBuf> = (0..builds.len())
            .map(|at| self.work.join(format!("ahead-{at}.tgz")))
            .collect();
        let added = async {
            let client = Client::new(NPM_DEADLINE);
            let all = builds.iter().zip(&files).enumerate();
            let each = all.map(|(at, (build, file))| {
                let seen = progress.seen_of(at);
                download(&client, build, self.limit, file, seen)
            });
            // Every one is waited for, so none still counts once one has failed.
            let every = async {
                let ended = futures::future::join_all(each).await;
                ended.into_iter().collect::<Result<Vec<()>, HttpError>>()
            };
            progress.more_follows(false);
            progress
                .downloads("Downloading its build", builds.len(), every)
                .await
                .map_err(|error| error.to_string())?;
            let adding = ["cache", "add"].iter().map(Path::new);
            let adding = self.npm(adding.chain(files.iter().map(PathBuf::as_path)));
            progress.step("Giving it to npm", adding).await
        }
        .await;
        for file in &files {
            // Never made, when its download failed.
            let _gone = std::fs::remove_file(file);
        }
        added
    }
}

/// One build downloaded into `file`, only as the bytes the lock pins.
async fn download(
    client: &Client,
    build: &LockedBuild,
    limit: u64,
    file: &Path,
    seen: localixd_http::Seen,
) -> Result<(), HttpError> {
    let pinned = Pinned::sha512_from_hex(build.integrity.as_hex())
        .ok_or_else(|| HttpError::NotFetchable(build.tarball.clone()))?;
    client
        .download_seen(&build.tarball, &pinned, limit, file, seen)
        .await
        .map(drop)
}
