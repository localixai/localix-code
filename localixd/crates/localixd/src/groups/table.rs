//! The process table, as the process adapter reads it from the system (`localixd_process::table`,
//! R6): each process's id, its group's, and when it started. A start time is what tells a process
//! from a later one that was given the same id, so a record of a group is its id with its
//! leader's start time.

use localixd_process::table::Row;

/// A process, or a group by its leader: its id, and when that process started.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Record {
    /// The process's id (a group's is its leader's).
    pub(crate) id: u32,
    /// When it started, as the system's table says it (`ps` on macOS: `Sat Nov 28 10:15:42 2026`,
    /// in UTC; the boot's id and the ticks since it on Linux: `6f1d…2a3b+912345`), compared whole.
    pub(crate) started: String,
}

/// The processes the system listed.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Table(Vec<Row>);

/// Every process of the machine; none when the table cannot be read.
pub(crate) async fn everything() -> Option<Table> {
    localixd_process::table::everything().await.map(Table)
}

/// The processes `pids` name, those still there.
pub(crate) async fn these(pids: &[u32]) -> Option<Table> {
    localixd_process::table::these(pids).await.map(Table)
}

impl Table {
    fn row(&self, pid: u32) -> Option<&Row> {
        self.0.iter().find(|row| row.pid == pid)
    }

    /// The process `pid` as a record, when it is listed.
    pub(crate) fn record(&self, pid: u32) -> Option<Record> {
        self.row(pid).map(|row| Record {
            id: row.pid,
            started: row.started.clone(),
        })
    }

    /// Whether the process `record` names is still running: its id listed with its start time.
    pub(crate) fn running(&self, record: &Record) -> bool {
        self.row(record.id)
            .is_some_and(|row| row.started == record.started)
    }

    /// Whether the group `record` names is still the one its leader started. Its leader there,
    /// still leading it, with the start time recorded: yes; its leader there with another start
    /// time, or leading no group of that id: no, the id was given to another process. No leader
    /// but members left: yes, as an id is never given out while a group of it is there (POSIX),
    /// so a group of the recorded id with no leader is what that leader left; nothing left: no.
    pub(crate) fn still_left(&self, record: &Record) -> bool {
        match self.row(record.id) {
            Some(leader) => leader.group == record.id && leader.started == record.started,
            None => self.0.iter().any(|row| row.group == record.id),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A table as the system lists it: a process leading its own group, a group with its
    /// leader and a member, a member whose leader is gone, a group led again by a later process,
    /// a process in another's group.
    fn table() -> Table {
        let row = |pid: u32, group: u32, started: &str| Row {
            pid,
            group,
            started: started.to_owned(),
        };
        Table(vec![
            row(1, 1, "Sat Nov 7 13:02:02 2026"),
            row(200, 200, "Sat Nov 28 10:00:00 2026"),
            row(201, 200, "Sat Nov 28 10:00:01 2026"),
            row(301, 300, "Sat Nov 28 10:00:02 2026"),
            row(400, 400, "Sat Nov 28 11:00:00 2026"),
            row(500, 1, "Sat Nov 28 11:00:00 2026"),
        ])
    }

    fn record(id: u32, started: &str) -> Record {
        Record {
            id,
            started: started.to_owned(),
        }
    }

    #[test]
    fn a_record_is_a_process_with_its_start() {
        assert_eq!(
            table().record(1),
            Some(record(1, "Sat Nov 7 13:02:02 2026"))
        );
        assert_eq!(table().record(2), None);
    }

    #[test]
    fn a_group_whose_leader_started_when_recorded_is_still_left() {
        let table = table();
        assert!(table.still_left(&record(200, "Sat Nov 28 10:00:00 2026")));
    }

    #[test]
    fn an_id_given_to_another_process_is_not_the_group_left() {
        let table = table();
        // The id leads a group again, started later: another process's.
        assert!(!table.still_left(&record(400, "Sat Nov 28 10:00:00 2026")));
        // The id is a process leading no group of its own.
        assert!(!table.still_left(&record(500, "Sat Nov 28 11:00:00 2026")));
    }

    #[test]
    fn members_left_without_their_leader_are_still_the_group_and_nothing_left_is_none() {
        let table = table();
        assert!(table.still_left(&record(300, "Sat Nov 28 10:00:00 2026")));
        assert!(!table.still_left(&record(600, "Sat Nov 28 10:00:00 2026")));
    }

    #[test]
    fn a_process_runs_while_its_id_is_listed_with_its_start_time() {
        let table = table();
        assert!(table.running(&record(201, "Sat Nov 28 10:00:01 2026")));
        assert!(!table.running(&record(201, "Sat Nov 28 09:00:00 2026")));
        assert!(!table.running(&record(202, "Sat Nov 28 10:00:01 2026")));
    }
}
