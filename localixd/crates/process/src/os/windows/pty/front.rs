//! The process in front of a Windows terminal, best effort: the newest process of the program's
//! tree (the deepest, then the latest started), as a shell's command is newer than the shell and
//! a command's own helper is under it. Windows tells a console's foreground only to a process
//! attached to that console, which the daemon is not; so a command started in the background of
//! a shell may read as in front. None when the table cannot be read.

use std::collections::BTreeMap;

use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};

/// The id of the newest process under `leader`, `leader` itself when it has none; none when the
/// table cannot be read or `leader` is not in it.
pub(super) fn newest(system: &mut Option<System>, leader: u32) -> Option<u32> {
    let system = system.as_mut()?;
    system.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    let mut children: BTreeMap<u32, Vec<(u32, u64)>> = BTreeMap::new();
    #[expect(
        clippy::iter_over_hash_type,
        reason = "each process is put under its parent, whose list is sorted after: the order read \
                  does not reach the answer"
    )]
    for process in system.processes().values() {
        if let Some(parent) = process.parent() {
            children
                .entry(parent.as_u32())
                .or_default()
                .push((process.pid().as_u32(), process.start_time()));
        }
    }
    for list in children.values_mut() {
        list.sort_unstable();
    }
    system.process(sysinfo::Pid::from_u32(leader))?;
    // Down the tree, one level at a time, keeping the latest started of the deepest level; a
    // process is visited once, so a table whose parents loop ends.
    let mut level = vec![(leader, 0_u64)];
    let mut seen = std::collections::BTreeSet::from([leader]);
    loop {
        let next: Vec<(u32, u64)> = level
            .iter()
            .flat_map(|(pid, _)| children.get(pid).into_iter().flatten().copied())
            .filter(|(pid, _)| seen.insert(*pid))
            .collect();
        if next.is_empty() {
            return level
                .iter()
                .max_by_key(|(_, started)| *started)
                .map(|(pid, _)| *pid);
        }
        level = next;
    }
}
