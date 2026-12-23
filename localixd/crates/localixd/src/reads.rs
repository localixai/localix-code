//! The core's reads of this machine ([`ReadCall`]), each off the async threads and on a task of
//! its own, so a folder that never answers (one behind a macOS permission prompt) holds only the
//! request that named it; the answer comes back as mail.

use std::path::Path;
use std::sync::Arc;

use localixd_contracts::frame::AskId;
use localixd_core::{
    FilesFailure, FolderRead, Found, Input, Print, ProjectRead, ReadAnswer, ReadCall,
};
use localixd_files::bounded::READ_DEADLINE;

use crate::adapters::Mailbox;
use crate::catalog::Catalog;
use crate::files::FilesLink;
use crate::itself::Itself;
use crate::shell::Mail;

/// Reads what `call` asks and mails the core the answer; a files call is carried out with the
/// search listings of `files` (`crate::files`), a check of the harnesses with `catalog`, the
/// daemon's own facts and log with `itself` (`crate::itself`).
#[expect(
    clippy::cognitive_complexity,
    reason = "over the limit when the lint came (2026-12-23); split when it next changes"
)]
pub async fn read(
    mailbox: Mailbox,
    files: Option<FilesLink>,
    catalog: Option<Arc<Catalog>>,
    itself: Option<Arc<Itself>>,
    ask: AskId,
    call: ReadCall,
) {
    let answer = match call {
        ReadCall::Folder(path) => {
            let read = localixd_fs::bounded(READ_DEADLINE, move || Ok(folder(Path::new(&path))));
            // A read that panicked or did not end in time (a mount that stopped answering) tells
            // the request nothing is there, never holds it (LXD-048).
            ReadAnswer::Folder(read.await.unwrap_or(FolderRead::Missing))
        }
        ReadCall::Project(path) => {
            let home = files.as_ref().and_then(FilesLink::home);
            let read = localixd_fs::bounded(READ_DEADLINE, move || {
                // The browser's chats' folder by its real path, read with the folder asked so a
                // link to it is told apart too; none while it is not there.
                let chats = (home.as_deref())
                    .map(|home| crate::access::browser_chats_of(&home.to_string_lossy()));
                let made = chats.and_then(|chats| localixd_fs::view::real(Path::new(&chats)));
                Ok(crate::files::project::project(
                    Path::new(&path),
                    home.as_deref(),
                    made.as_deref(),
                ))
            })
            .await;
            ReadAnswer::Project(read.unwrap_or(ProjectRead::Missing))
        }
        ReadCall::Print(path) => {
            let read = localixd_fs::bounded(READ_DEADLINE, move || {
                localixd_fs::session::print(Path::new(&path))
            })
            .await;
            // A file that cannot be read now, or late, is not known unchanged: no print, so the
            // core replays the session from its harness rather than serve what it kept.
            ReadAnswer::Print(read.ok().flatten().map(core_print))
        }
        ReadCall::Find(ask) => {
            let read = localixd_fs::bounded(READ_DEADLINE, move || {
                let Some(path) = localixd_fs::session::find(Path::new(&ask.root), &ask.name)?
                else {
                    return Ok(None);
                };
                let print = localixd_fs::session::print(&path)?;
                Ok(print.map(|print| Found {
                    path: path.to_string_lossy().into_owned(),
                    print: core_print(print),
                }))
            })
            .await;
            // A folder that cannot be read now, or late, finds nothing: the session is then used
            // as it is, with nothing to compare.
            ReadAnswer::Found(read.ok().flatten())
        }
        ReadCall::Files(call) => ReadAnswer::Files(match &files {
            Some(files) => crate::files::carry(files, *call).await,
            // Only before `Adapters::serve_git`: a search must never run git with nothing set.
            None => Err(FilesFailure::Failed(
                "the daemon's files are not set up".to_owned(),
            )),
        }),
        ReadCall::Machine => ReadAnswer::Machine(crate::machine::facts().await.map(Box::new)),
        ReadCall::Daemon => ReadAnswer::Daemon(match itself {
            Some(itself) => itself.facts().await.map(Box::new),
            None => Err(UNSET.to_owned()),
        }),
        ReadCall::Log(asked) => ReadAnswer::Log(match itself {
            Some(itself) => itself.log_tail(asked).await,
            None => Err(UNSET.to_owned()),
        }),
        ReadCall::Harnesses { network } => {
            ReadAnswer::Harnesses(crate::catalog::check(catalog, network, &mailbox).await)
        }
        ReadCall::HarnessChange(change) => {
            ReadAnswer::HarnessChanged(crate::manage::change(catalog, change, &mailbox).await)
        }
        ReadCall::RegistryAgents => {
            ReadAnswer::RegistryAgents(crate::manage::agents(catalog).await)
        }
        ReadCall::Ask(ask) => ReadAnswer::Asked(crate::asks::ask(*ask).await),
        ReadCall::Lineage(pid) => {
            let most = localixd_core::terminals::LINEAGE.saturating_add(1);
            ReadAnswer::Lineage(localixd_process::table::lineage(pid, most).await)
        }
    };
    drop(mailbox.send(Mail::Input(Input::Read(ask, answer))).await);
}

/// Why the daemon cannot say of itself: only before `Adapters::serve_itself`.
const UNSET: &str = "the daemon's own places are not set up";

/// What is at `path`: a folder by its real path, links followed, or why not. Access decides on
/// the real path, so a folder the system gives none for is missing, never taken as written.
fn folder(path: &Path) -> FolderRead {
    match std::fs::metadata(path) {
        Ok(meta) if meta.is_dir() => localixd_fs::view::real(path)
            .map_or(FolderRead::Missing, |real| {
                FolderRead::Real(real.to_string_lossy().into_owned())
            }),
        Ok(_) => FolderRead::NotAFolder,
        Err(_) => FolderRead::Missing,
    }
}

/// The core's print of a session file, from the file system adapter's.
fn core_print(print: localixd_fs::session::Print) -> Print {
    Print {
        dev: print.id.device,
        ino: print.id.index,
        size: print.size,
        tail: print.tail,
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, reason = "test code: a failure is the test's")]

    use super::*;

    /// A folder is decided on by its real path, so one the system will not give it for is not
    /// there: on macOS a folder named by its number on its volume (`/.vol`).
    #[cfg(target_os = "macos")]
    #[test]
    fn a_folder_with_no_real_path_is_missing() {
        use localixd_os::{Native, PrivateFiles as _};
        let dir = tempfile::TempDir::new().unwrap();
        let id = Native::file_id(dir.path()).unwrap();
        let named = format!("/.vol/{}/{}", id.device, id.index);
        assert!(std::fs::metadata(&named).unwrap().is_dir());
        assert_eq!(folder(Path::new(&named)), FolderRead::Missing);
    }
}
