//! One item brought: its files downloaded and held to their digests by the same download every
//! agent's build takes (`localixd_http`), unpacked, a large net made small (`ears::pack`), and left whole in a folder of its own
//! for the keeper to move into place. Whatever ends it, let go included, that folder is removed, so nothing
//! half brought is ever where a model is read from. Its bytes are told as they
//! come, a few times a second at most (`crate::progress`).

use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::Duration;

use localixd_contracts::ext::voice::VoiceFault;
use localixd_core::VoiceEvent;
use localixd_fs::builds::{self, Unpacked};
use localixd_http::{Client, HttpError, Pinned};
use localixd_os::{Native, PrivateFiles as _, RemoveOnDrop};
use tokio::sync::mpsc;

use super::ears::pack;
use super::folder::{COMING, Part, Plan};
use crate::progress::Progress;

/// How long one download may take: the largest is 257 MB, on a line of a fifth of a megabit.
const DOWNLOAD_WITHIN: Duration = Duration::from_hours(3);
/// The most bytes a file unpacks to (S6).
const UNPACKED_MAX: u64 = 1 << 30;

/// Why an item was not brought: what a client is told, and the log's words.
#[derive(Debug)]
pub(super) struct NotBrought {
    pub(super) why: VoiceFault,
    pub(super) said: String,
}

/// What the system said of a file that could not be written.
fn of_io(error: &std::io::Error) -> VoiceFault {
    if matches!(
        error.kind(),
        ErrorKind::StorageFull | ErrorKind::QuotaExceeded
    ) {
        VoiceFault::Space
    } else {
        VoiceFault::Broken
    }
}

fn of_http(error: &HttpError) -> VoiceFault {
    match error {
        HttpError::Digest { .. } | HttpError::TooLarge { .. } => VoiceFault::Damaged,
        HttpError::Transport { .. } | HttpError::Body { .. } => VoiceFault::Offline,
        HttpError::Status { status, .. } if *status == 429 || *status >= 500 => VoiceFault::Offline,
        HttpError::Write { source, .. } => of_io(source),
        HttpError::Status { .. }
        | HttpError::NotFetchable(_)
        | HttpError::LeftHttps(_)
        | HttpError::Redirects(_)
        | HttpError::Stopped(_) => VoiceFault::Broken,
    }
}

fn of_unpacked(error: &Unpacked) -> VoiceFault {
    match error {
        Unpacked::Io { source, .. } => of_io(source),
        Unpacked::Unreadable(_)
        | Unpacked::TooLarge(_)
        | Unpacked::TooMany(_)
        | Unpacked::LinkOut(_)
        | Unpacked::HardLink(_)
        | Unpacked::Outside(_)
        | Unpacked::Through(_)
        | Unpacked::NotAMember(_)
        | Unpacked::NotInArchive(_)
        | Unpacked::CommandOutside(_)
        | Unpacked::NotAFile(_) => VoiceFault::Damaged,
    }
}

impl From<HttpError> for NotBrought {
    fn from(error: HttpError) -> Self {
        Self {
            why: of_http(&error),
            said: error.to_string(),
        }
    }
}

impl From<Unpacked> for NotBrought {
    fn from(error: Unpacked) -> Self {
        Self {
            why: of_unpacked(&error),
            said: error.to_string(),
        }
    }
}

fn broken(said: &impl ToString) -> NotBrought {
    NotBrought {
        why: VoiceFault::Broken,
        said: said.to_string(),
    }
}

/// Brings what `plan` names, its bytes told as those of `job`; the folder its files are in.
///
/// # Errors
/// [`NotBrought`], nothing left behind.
pub(super) async fn bring(
    root: PathBuf,
    plan: Plan,
    job: u32,
    events: mpsc::Sender<VoiceEvent>,
) -> Result<RemoveOnDrop, NotBrought> {
    let progress = Progress::none();
    let mut counting = progress.counting();
    let size = plan.size();
    let mut work = std::pin::pin!(download(&root, &plan, &progress));
    loop {
        let (got, _) = tokio::select! {
            biased;
            done = &mut work => return done,
            bytes = counting.news() => bytes,
        };
        drop(events.send(VoiceEvent::Coming { job, got, size }).await);
    }
}

async fn download(
    root: &Path,
    plan: &Plan,
    progress: &Progress,
) -> Result<RemoveOnDrop, NotBrought> {
    // Its owner's alone (S4), made by the first pack.
    match Native::new_private_folder(root) {
        Err(error) if error.kind() != ErrorKind::AlreadyExists => {
            return Err(Unpacked::Io {
                path: root.to_owned(),
                source: error,
            }
            .into());
        }
        Ok(()) | Err(_) => {}
    }
    let folder = builds::fresh_folder(root, COMING)?;
    let folder = RemoveOnDrop::new(folder, |path| std::fs::remove_dir_all(path));
    let client = Client::new(DOWNLOAD_WITHIN);
    for part in &plan.0 {
        file(&client, folder.path(), part, progress).await?;
    }
    Ok(folder)
}

/// Downloads a file into `folder` and leaves it there under its name, unpacked and as small as it is to be.
async fn file(
    client: &Client,
    folder: &Path,
    Part {
        name,
        release,
        bits,
    }: &Part,
    progress: &Progress,
) -> Result<(), NotBrought> {
    let pinned = Pinned::from_hex(release.sha256.as_hex()).ok_or_else(|| broken(&"no checksum"))?;
    let came = folder.join(format!("{name}.came"));
    let fetched = client.download_seen(&release.url, &pinned, release.size, &came, progress.seen());
    progress
        .download(format!("Downloading {name}"), fetched)
        .await?;
    let (to, bits) = (folder.join(name), *bits);
    let zipped = Path::new(&release.url).extension() == Some("gz".as_ref());
    let left = tokio::task::spawn_blocking(move || {
        let io = |path: &Path| {
            let path = path.to_owned();
            move |source| Unpacked::Io { path, source }
        };
        if let Some(bits) = bits {
            let small = pack(&came, bits).map_err(|error| broken(&error))?;
            builds::replace_private(&to, &small)?;
        } else if zipped {
            localixd_fs::archive::gunzip(&came, &to, UNPACKED_MAX)?;
        } else {
            return Ok(std::fs::rename(&came, &to).map_err(io(&to))?);
        }
        // Not left to the end: the largest of them is four times all that stays.
        Ok(std::fs::remove_file(&came).map_err(io(&came))?)
    });
    left.await.map_err(|stopped| broken(&stopped))?
}
