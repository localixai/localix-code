//! One item brought: its files downloaded and held to their digests by the same download every
//! agent's build takes (`localixd_http`), unpacked, a large net made small (`ears::pack`), and left whole in a folder of its own
//! for the keeper to move into place. Whatever ends it, let go included, that folder is removed, so nothing
//! half brought is ever where a model is read from. Its bytes are told as they
//! come, a few times a second at most (`crate::progress`).

use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::Arc;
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

/// The folder an item comes in, held by whoever works in it: it is removed once the last of them lets go, so not under the hands
/// of a file that is being made small though nobody waits for that any more.
pub(super) type Incoming = Arc<RemoveOnDrop>;

/// Removes a folder where the system may be waited for: who lets go last may be the runtime's own thread.
fn remove(folder: &Path) -> std::io::Result<()> {
    let folder = folder.to_owned();
    let gone = move || std::fs::remove_dir_all(folder);
    match tokio::runtime::Handle::try_current() {
        Ok(runtime) => {
            // What a daemon that ends leaves of it, the next one sweeps.
            drop(runtime.spawn_blocking(gone));
            Ok(())
        }
        Err(_) => gone(),
    }
}

/// Does `work` in `folder` on a thread that may wait. It goes on to its end whoever stops waiting for it, and the folder with it.
async fn in_folder<T: Send + 'static>(
    folder: &Incoming,
    work: impl FnOnce(&Path) -> Result<T, NotBrought> + Send + 'static,
) -> Result<T, NotBrought> {
    let folder = Arc::clone(folder);
    let left = tokio::task::spawn_blocking(move || work(folder.path()));
    left.await.map_err(|stopped| broken(&stopped))?
}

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
) -> Result<Incoming, NotBrought> {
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

async fn download(root: &Path, plan: &Plan, progress: &Progress) -> Result<Incoming, NotBrought> {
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
    let folder = Arc::new(RemoveOnDrop::new(folder, remove));
    let client = Client::new(DOWNLOAD_WITHIN);
    for part in &plan.0 {
        file(&client, &folder, part, progress).await?;
    }
    Ok(folder)
}

/// Downloads a file into `folder` and leaves it there under its name, unpacked and as small as it is to be.
async fn file(
    client: &Client,
    folder: &Incoming,
    Part {
        name,
        release,
        bits,
    }: &Part,
    progress: &Progress,
) -> Result<(), NotBrought> {
    let pinned = Pinned::from_hex(release.sha256.as_hex()).ok_or_else(|| broken(&"no checksum"))?;
    let came = folder.path().join(format!("{name}.came"));
    let fetched = client.download_seen(&release.url, &pinned, release.size, &came, progress.seen());
    progress
        .download(format!("Downloading {name}"), fetched)
        .await?;
    let (name, bits) = (name.clone(), *bits);
    let zipped = Path::new(&release.url).extension() == Some("gz".as_ref());
    let made = in_folder(folder, move |folder| {
        let to = folder.join(name);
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
    made.await
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken expectation is the test's failure"
)]
mod tests {
    use std::sync::mpsc::sync_channel;

    use super::*;

    /// A download that is given up as its file is made small: that goes on where nobody can stop it, writes what it writes, and
    /// nothing of it is left.
    #[tokio::test]
    async fn a_folder_is_removed_once_the_last_work_in_it_has_ended() {
        let root = tempfile::tempdir().unwrap();
        let path = builds::fresh_folder(root.path(), COMING).unwrap();
        let folder = Arc::new(RemoveOnDrop::new(path.clone(), remove));
        let (begins, begun) = tokio::sync::oneshot::channel();
        let (goes_on, waits) = sync_channel(1);
        let (says, wrote) = tokio::sync::oneshot::channel();
        let task = tokio::spawn(async move {
            let work = in_folder(&folder, move |folder| {
                begins.send(()).unwrap();
                waits.recv().unwrap();
                says.send(std::fs::write(folder.join("net"), "small").is_ok())
                    .unwrap();
                Ok(())
            });
            work.await
        });
        begun.await.unwrap();
        task.abort();
        assert!(task.await.unwrap_err().is_cancelled());
        goes_on.send(()).unwrap();
        assert!(wrote.await.unwrap(), "it was removed under its hands");
        let gone = async {
            while path.exists() {
                tokio::task::yield_now().await;
            }
        };
        tokio::time::timeout(Duration::from_secs(20), gone)
            .await
            .unwrap();
    }
}
