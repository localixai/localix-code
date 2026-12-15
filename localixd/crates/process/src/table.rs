//! The machine's process table, as the system says it (`os::Processes`): each process's id, its
//! tree's, and when it started. A start time is what tells a process from a later one that was
//! given the same id; it is compared whole and never read for anything else. And a process's
//! line of parents (sysinfo, by id, on every system, as the process in front is read): which
//! terminal a process runs under.

use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};

use crate::os::{Native, Processes as _};

/// One process of the table.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Row {
    /// Its id.
    pub pid: u32,
    /// The id of the tree it is in (its group's on Unix).
    pub group: u32,
    /// When it started, in the system's own words, the same each time it is read.
    pub started: String,
}

/// Every process of the machine; none when the table cannot be read.
pub async fn everything() -> Option<Vec<Row>> {
    Native::everything().await
}

/// The processes `pids` name, those still there; none when the table cannot be read.
pub async fn these(pids: &[u32]) -> Option<Vec<Row>> {
    Native::these(pids).await
}

/// The process `pid` and its parents, nearest first, at most `most` of them: the chain ends at a
/// process with no parent, one the system will not say, or one met before. `pid` alone when the
/// system cannot be read; the table is read off the runtime's threads.
pub async fn lineage(pid: u32, most: usize) -> Vec<u32> {
    let read = tokio::task::spawn_blocking(move || parents(pid, most)).await;
    read.unwrap_or_else(|_| vec![pid])
}

/// [`lineage`], read now.
fn parents(pid: u32, most: usize) -> Vec<u32> {
    let mut chain = Vec::with_capacity(most.min(64));
    let Ok(mut system) = System::new() else {
        chain.push(pid);
        return chain;
    };
    let mut at = pid;
    while chain.len() < most {
        chain.push(at);
        let id = sysinfo::Pid::from_u32(at);
        let what = ProcessRefreshKind::nothing();
        system.refresh_processes_specifics(ProcessesToUpdate::Some(&[id]), true, what);
        let parent = system.process(id).and_then(sysinfo::Process::parent);
        match parent.map(sysinfo::Pid::as_u32) {
            Some(parent) if parent != 0 && !chain.contains(&parent) => at = parent,
            Some(_) | None => break,
        }
    }
    chain
}

#[cfg(test)]
mod tests {
    use super::lineage;

    #[tokio::test]
    async fn this_process_runs_under_its_parent() {
        let me = std::process::id();
        let chain = lineage(me, 64).await;
        assert_eq!(chain.first(), Some(&me));
        assert!(chain.len() >= 2, "{chain:?}");
        assert!(lineage(me, 1).await == [me], "bounded");
    }
}
