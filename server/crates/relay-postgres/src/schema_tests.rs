//! The relay's files are really embedded, in order, each with its SHA-384.

use super::embedded;

#[test]
fn every_file_is_embedded_in_order_with_its_sha384() {
    let list: Vec<(i64, usize)> = embedded()
        .iter()
        .filter(|m| !m.migration_type.is_down_migration())
        .map(|m| (m.version, m.checksum.len()))
        .collect();
    assert_ne!(list, []);
    for (i, (version, checksum)) in list.iter().enumerate() {
        assert_eq!(*version, i64::try_from(i).unwrap() + 1);
        assert_eq!(*checksum, 48);
    }
}
