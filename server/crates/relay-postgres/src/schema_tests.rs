//! The comparison of the embedded migrations with `_sqlx_migrations`: newer rows allowed, a
//! missing, failed or changed embedded one found, and the files really embedded.

use super::{Applied, Mismatch, embedded, first_changed, first_mismatch, versions};

fn row(version: i64, success: bool, checksum: u8) -> Applied {
    Applied {
        version,
        success,
        checksum: vec![checksum; 48],
    }
}

fn files() -> Vec<(i64, Vec<u8>)> {
    vec![(1, vec![1; 48]), (2, vec![2; 48])]
}

#[test]
fn every_file_is_embedded_in_order_with_its_sha384() {
    let list = versions(&embedded());
    assert_ne!(list, [] as [(i64, Vec<u8>); 0]);
    for (i, (version, checksum)) in list.iter().enumerate() {
        assert_eq!(*version, i64::try_from(i).unwrap() + 1);
        assert_eq!(checksum.len(), 48);
    }
}

#[test]
fn at_head_nothing_is_wrong() {
    let rows = [row(1, true, 1), row(2, true, 2)];
    assert_eq!(first_mismatch(&files(), &rows), None);
    assert_eq!(first_changed(&files(), &rows), None);
}

#[test]
fn a_newer_migration_is_allowed() {
    let rows = [row(1, true, 1), row(2, true, 2), row(99_999_999, true, 9)];
    assert_eq!(first_mismatch(&files(), &rows), None);
    assert_eq!(first_changed(&files(), &rows), None);
}

#[test]
fn a_missing_or_failed_migration_is_not_applied() {
    assert_eq!(
        first_mismatch(&files(), &[row(1, true, 1)]),
        Some(Mismatch::NotApplied(2))
    );
    assert_eq!(
        first_mismatch(&files(), &[row(1, true, 1), row(2, false, 2)]),
        Some(Mismatch::NotApplied(2))
    );
    assert_eq!(first_mismatch(&files(), &[]), Some(Mismatch::NotApplied(1)));
    assert_eq!(first_changed(&files(), &[row(1, true, 1)]), None);
}

#[test]
fn a_changed_checksum_is_found_wherever_it_is() {
    let rows = [row(1, true, 1), row(2, true, 7)];
    assert_eq!(first_mismatch(&files(), &rows), Some(Mismatch::Changed(2)));
    assert_eq!(first_changed(&files(), &rows), Some(2));
    assert_eq!(first_changed(&files(), &[row(1, true, 7)]), Some(1));
}
