//! The session service's files are embedded in order, each with its SHA-384, into their own table.

use super::embedded;

#[test]
fn every_file_is_embedded_in_order_into_its_own_table() {
    let migrator = embedded();
    assert_eq!(migrator.table_name, "session._sqlx_migrations");
    let list: Vec<(i64, usize)> = migrator
        .iter()
        .map(|m| (m.version, m.checksum.len()))
        .collect();
    assert_ne!(list, []);
    for (i, (version, checksum)) in list.iter().enumerate() {
        assert_eq!(*version, i64::try_from(i).unwrap() + 1);
        assert_eq!(*checksum, 48);
    }
}
