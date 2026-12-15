//! The shell's half of `_ai.localix/machine/info`: what this machine is, read anew at each ask, as
//! the person may have renamed it since; the system's own name alone is read once a run, as it does
//! not change while the daemon runs. Each fact is the system's port's (`localixd_os::Machine`:
//! `/proc` and `sysctl` on Unix, the system's calls and registry on Windows), asked off the async
//! threads and within a deadline each; what the port said is made a name by [`name`].

pub mod name;
pub mod system;

use std::num::NonZeroUsize;
use std::time::Duration;

use localixd_contracts::wire::{Count, MAX_SAFE};
use localixd_core::MachineFacts;
use localixd_os::{Machine as _, Native};
use tokio::sync::{OnceCell, watch};

/// How long asking the system may take before the fact is let go: a busy machine's slow
/// answer keeps the facts it gave before (the name), or gives none.
const ASK_DEADLINE: Duration = Duration::from_secs(2);

/// The system's own name and version, read once a run.
static OS_NAME: OnceCell<Option<String>> = OnceCell::const_new();

/// The last name the system gave this machine: a later ask that does not answer in time (a busy
/// machine) keeps it, so the name a client shows does not flip to the plain one and back.
static LAST_OWN: std::sync::LazyLock<watch::Sender<Option<String>>> =
    std::sync::LazyLock::new(|| watch::Sender::new(None));

/// This machine's facts now; `None` only when no name could be made, which the plain names
/// always are (`name::machine_name`).
pub async fn facts() -> Option<MachineFacts> {
    let platform = system::node_os(std::env::consts::OS);
    let os_name = OS_NAME
        .get_or_init(|| async { asked(Native::os_name).await.flatten() })
        .await
        .clone();
    let (read, asked_own) = tokio::join!(asked(Native::system), asked(Native::own_name));
    let read = read.unwrap_or_default();
    let own = remember(&LAST_OWN, asked_own.flatten());
    let hostname = read.hostname.unwrap_or_default();
    let name = name::machine_name(platform, own.as_deref(), &hostname)?;
    // A count the system did not say: as many processors as this process may use, no memory.
    let cpus = read.cpus.filter(|cpus| *cpus > 0).unwrap_or_else(|| {
        let usable = std::thread::available_parallelism().map_or(1, NonZeroUsize::get);
        u64::try_from(usable).unwrap_or(1)
    });
    Some(MachineFacts {
        os: platform.to_owned(),
        os_name,
        kernel: read.kernel.unwrap_or_default(),
        arch: system::node_arch(std::env::consts::ARCH).to_owned(),
        name,
        hostname,
        cpus: count(cpus),
        memory: count(read.memory.unwrap_or(0)),
        home: home(),
    })
}

/// What the port says by `ask`, run where it may block; none when it did not answer within
/// [`ASK_DEADLINE`].
async fn asked<T: Send + 'static>(ask: fn() -> T) -> Option<T> {
    localixd_fs::bounded(ASK_DEADLINE, move || Ok(ask()))
        .await
        .ok()
}

/// The name the system gave now, or else the last one it gave: a fact read before stands until the
/// system says another.
fn remember(last: &watch::Sender<Option<String>>, asked: Option<String>) -> Option<String> {
    if asked.is_some() {
        last.send_replace(asked.clone());
        return asked;
    }
    last.borrow().clone()
}

/// `value` as the wire's count, held to what a JavaScript number holds.
fn count(value: u64) -> Count {
    Count::new(value.min(MAX_SAFE)).unwrap_or(Count::constant::<MAX_SAFE>())
}

/// The person's home folder as the system names it (`Places::home`, from this process's
/// environment); none when it names none.
fn home() -> Option<String> {
    let env: std::collections::BTreeMap<String, String> = std::env::vars().collect();
    <Native as localixd_os::Places>::home(&env).map(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn this_machine_says_what_it_is() {
        let read = facts().await.unwrap();
        assert!(
            ["darwin", "linux", "win32"].contains(&read.os.as_str()),
            "{}",
            read.os
        );
        assert!(
            ["arm64", "x64"].contains(&read.arch.as_str()),
            "{}",
            read.arch
        );
        assert!(!read.kernel.is_empty() && !read.hostname.is_empty());
        assert!(read.cpus.get() > 0 && read.memory.get() > 1024 * 1024);
        assert!(read.os_name.is_some());
        // Read again, the same machine: once the system has named it, a busy ask keeps that name.
        // (A first ask a loaded machine did not answer in time gave the plain name; the next one
        // may name it, which is not a change of machine.)
        if LAST_OWN.borrow().is_some() {
            assert_eq!(facts().await.map(|again| again.name), Some(read.name));
        }
    }

    #[test]
    fn a_name_the_system_gave_stands_when_a_later_ask_does_not_answer() {
        let last = watch::Sender::new(None);
        assert_eq!(remember(&last, None), None);
        assert_eq!(
            remember(&last, Some("Ana's Mac".into())),
            Some("Ana's Mac".into())
        );
        assert_eq!(remember(&last, None), Some("Ana's Mac".into()));
        assert_eq!(
            remember(&last, Some("Workshop".into())),
            Some("Workshop".into())
        );
        assert_eq!(remember(&last, None), Some("Workshop".into()));
    }
}
