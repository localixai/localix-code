//! A registry build installed: downloaded against its pinned digest into a fresh private folder
//! beside its place, unpacked by the daemon itself once every member's name, kind, link and size
//! is checked from the archive's listing (S6), never through a link, the unpacked tree checked
//! again on disk, and moved
//! into `<home>/agents/<id>/<version>` only once its command is found inside it (and, for an npm
//! package, its dependencies are installed beside it: `npm.rs`). A failure at any step leaves
//! nothing behind.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use localixd_fs::builds::{self, Unpacked};
use localixd_harness::definition::HarnessDefinition;
use localixd_http::{Client, HttpError, Pinned};

use crate::progress::Progress;
use localixd_fs::archive::{self, Bounds, Packing};
use localixd_registry::archive::{
    ARCHIVE_MAX_BYTES, ArchiveError, ArchiveKind, UNPACKED_MAX_BYTES, UNPACKED_MAX_ENTRIES,
    archive_kind, check_members,
};
use localixd_registry::definition::{BinaryPlan, BuildDigest};
use localixd_registry::entry::Target;
use localixd_registry::path::resolve_as;

pub(crate) mod npm;

/// What an install may take: the download, the bytes and the entries unpacked.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Limits {
    /// The download, in bytes.
    pub download: u64,
    /// What the archive unpacks to, in bytes.
    pub bytes: u64,
    /// How many entries it holds.
    pub entries: usize,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            download: ARCHIVE_MAX_BYTES,
            bytes: UNPACKED_MAX_BYTES,
            entries: UNPACKED_MAX_ENTRIES,
        }
    }
}

/// Why a build was not installed.
#[derive(Debug, thiserror::Error)]
pub enum InstallError {
    /// The download failed or was not the pinned build.
    #[error(transparent)]
    Http(#[from] HttpError),
    /// The archive's kind, names or count are refused.
    #[error(transparent)]
    Archive(#[from] ArchiveError),
    /// The unpacked tree is refused, or a folder could not be made.
    #[error(transparent)]
    Unpacked(#[from] Unpacked),
    /// The unpacking's thread stopped before it finished.
    #[error("unpacking stopped: {0}")]
    Stopped(String),
    /// `npm install` of an npm package's dependencies failed.
    #[error("npm could not install its dependencies: {0}")]
    Npm(String),
    /// The digest the plan carries is not one (a bug the registry's checks rule out).
    #[error("{0}: its build has no checksum")]
    NoChecksum(String),
}

/// Lists the archive's members and has the registry check them (names, kinds, links, count,
/// bytes) before anything is written; then unpacks it into `out`, never through a link, and
/// checks what is there (S6).
async fn unpack(
    kind: ArchiveKind,
    file: &Path,
    out: &Path,
    limits: Limits,
) -> Result<(), InstallError> {
    let packing = match kind {
        ArchiveKind::Tar => Packing::Tar,
        ArchiveKind::Zip => Packing::Zip,
        ArchiveKind::Raw => return Ok(()),
    };
    let bounds = Bounds {
        entries: limits.entries,
        bytes: limits.bytes,
    };
    let (file, out) = (file.to_owned(), out.to_owned());
    let done = tokio::task::spawn_blocking(move || {
        let listed = archive::members(packing, &file, bounds)?;
        check_members(&listed, limits.entries, limits.bytes)?;
        archive::unpack(packing, &file, &out, bounds)?;
        builds::contained_in(&out, limits.bytes)?;
        Ok::<(), InstallError>(())
    });
    done.await
        .map_err(|stopped| InstallError::Stopped(stopped.to_string()))?
}

/// Puts the downloaded build into `out`: unpacked, or as the command itself for a raw binary.
async fn place(
    build: Build<'_>,
    client: &Client,
    (work, out): (&Path, &Path),
    limits: Limits,
    progress: &Progress,
) -> Result<PathBuf, InstallError> {
    let Build {
        name,
        target,
        digest,
    } = build;
    let pinned = match digest {
        BuildDigest::Sha256(digest) => Pinned::from_hex(digest.as_hex()),
        BuildDigest::Sha512(digest) => Pinned::sha512_from_hex(digest.as_hex()),
    }
    .ok_or_else(|| InstallError::NoChecksum(name.to_owned()))?;
    let kind = archive_kind(&target.archive)?;
    let folder = out.to_string_lossy();
    if kind == ArchiveKind::Raw {
        let command = resolve_as(crate::access::paths(), &folder, &target.cmd)
            .map(PathBuf::from)
            .ok_or_else(|| Unpacked::CommandOutside(target.cmd.clone()))?;
        if let Some(parent) = command.parent() {
            std::fs::create_dir_all(parent).map_err(|source| Unpacked::Io {
                path: parent.to_owned(),
                source,
            })?;
        }
        let fetched = client.download_seen(
            &target.archive,
            &pinned,
            limits.download,
            &command,
            progress.seen(),
        );
        progress
            .download(format!("Downloading {name}"), fetched)
            .await?;
    } else {
        let file = work.join("download");
        let fetched = client.download_seen(
            &target.archive,
            &pinned,
            limits.download,
            &file,
            progress.seen(),
        );
        progress
            .download(format!("Downloading {name}"), fetched)
            .await?;
        let unpacked = unpack(kind, &file, out, limits);
        progress.step("Unpacking it", unpacked).await?;
    }
    Ok(builds::command_in(out, &target.cmd)?)
}

/// A build to download: what it is called in an error, where it is and what it is pinned to.
#[derive(Debug, Clone, Copy)]
pub struct Build<'a> {
    /// What it is, for the person: an agent's id, `node`.
    pub name: &'a str,
    /// The archive and the command inside it.
    pub target: &'a Target,
    /// What the download must match.
    pub digest: &'a BuildDigest,
}

/// Downloads `build`, checks it against its digest, unpacks it into a fresh folder beside `dir`
/// and moves that into `dir` once its command is found inside it; the command's path there. A
/// failure leaves nothing behind. `install_binary` for a registry build, and Node.js
/// (`crate::node`).
///
/// # Errors
/// [`InstallError`] saying which step refused.
pub async fn install_build(
    build: Build<'_>,
    dir: &Path,
    client: &Client,
    limits: Limits,
) -> Result<PathBuf, InstallError> {
    let parent = dir.parent().unwrap_or_else(|| Path::new("/")).to_owned();
    let work = builds::fresh_folder(&parent, ".install-")?;
    let out = work.join("out");
    let placed = match std::fs::create_dir(&out) {
        Ok(()) => place(build, client, (&work, &out), limits, &Progress::none()).await,
        Err(source) => Err(Unpacked::Io {
            path: out.clone(),
            source,
        }
        .into()),
    };
    // The command's place inside the build, from the folder's real path, as the command is.
    let real = std::fs::canonicalize(&out).unwrap_or_else(|_gone| out.clone());
    let moved = placed.and_then(|command| {
        let inside = command.strip_prefix(&real).unwrap_or(&command).to_owned();
        builds::put_in_place(&out, dir)?;
        Ok(dir.join(inside))
    });
    builds::remove_all(&work);
    moved
}

/// Downloads `plan`'s build, checks it against its SHA-256, unpacks it into a fresh folder and
/// moves that into `plan.dir` once its command is found inside it. A failure leaves nothing
/// behind. The definition's `argv[0]` is the command's absolute path there.
///
/// # Errors
/// [`InstallError`] saying which step refused.
pub async fn install_binary(
    plan: &BinaryPlan,
    client: &Client,
    limits: Limits,
    env: &BTreeMap<String, String>,
    progress: &Progress,
) -> Result<HarnessDefinition, InstallError> {
    let dir = PathBuf::from(&plan.dir);
    let parent = dir.parent().unwrap_or_else(|| Path::new("/")).to_owned();
    let work = builds::fresh_folder(&parent, ".install-")?;
    let out = work.join("out");
    let placed = match std::fs::create_dir(&out) {
        Ok(()) => {
            let build = Build {
                name: plan.definition.id.as_str(),
                target: &plan.target,
                digest: &plan.digest,
            };
            place(build, client, (&work, &out), limits, progress).await
        }
        Err(source) => Err(Unpacked::Io {
            path: out.clone(),
            source,
        }
        .into()),
    };
    let installed = match (placed, &plan.dependencies) {
        (Ok(_command), Some(dependencies)) => {
            let installed = npm::install_dependencies(dependencies, &out, limits, env);
            progress
                .step("Installing its npm dependencies", installed)
                .await
        }
        (placed, _) => placed.map(|_command| ()),
    };
    let moved = installed.and_then(|()| Ok(builds::put_in_place(&out, &dir)?));
    builds::remove_all(&work);
    builds::remove_if_empty(&parent);
    moved.map(|()| plan.definition.clone())
}
