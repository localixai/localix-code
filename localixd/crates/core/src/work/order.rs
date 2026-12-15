//! A task's place in its column (`order`): a whole number the daemon gives, the lowest first.
//! Places are [`GAP`] apart when given at a column's end, and a task put between two others takes
//! the middle of their gap, so a move touches no other task while there is room. When there is
//! none (two neighbours one apart, or the end past what a client's number holds), the column is
//! numbered again, [`GAP`] apart from [`GAP`], and every task whose place changed is a change of
//! its own.

use localixd_contracts::wire::MAX_SAFE;

/// The distance between two places given at a column's end or by a renumbering.
pub(crate) const GAP: u64 = 1 << 20;

/// The place for a task put at index `at` of a column whose other places are `others` (in their
/// order): before the one at `at`, or at the end when `at` is past the last. None when there is no
/// room there and the column is to be numbered again.
pub(crate) fn between(others: &[u64], at: usize) -> Option<u64> {
    let low = at
        .checked_sub(1)
        .and_then(|before| others.get(before))
        .copied()
        .unwrap_or(0);
    match others.get(at) {
        Some(&high) => {
            let room = high.saturating_sub(low);
            (room >= 2).then(|| low + room / 2)
        }
        None => low.checked_add(GAP).filter(|place| *place <= MAX_SAFE),
    }
}

/// The places of a column of `count` tasks numbered again: [`GAP`] apart from [`GAP`].
pub(crate) fn renumbered(count: usize) -> impl Iterator<Item = u64> {
    (1..=u64::try_from(count).unwrap_or(u64::MAX)).map(|nth| nth.saturating_mul(GAP))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_empty_column_starts_one_gap_in_and_the_end_goes_one_gap_on() {
        assert_eq!(between(&[], 0), Some(GAP));
        assert_eq!(between(&[GAP, 2 * GAP], 2), Some(3 * GAP));
    }

    #[test]
    fn a_place_between_two_takes_the_middle_and_none_when_they_touch() {
        assert_eq!(between(&[GAP, 2 * GAP], 1), Some(GAP + GAP / 2));
        assert_eq!(between(&[GAP], 0), Some(GAP / 2));
        assert_eq!(between(&[4, 5], 1), None);
        assert_eq!(between(&[1], 0), None);
        assert_eq!(between(&[4, 6], 1), Some(5));
    }

    #[test]
    fn past_a_clients_number_the_end_has_no_room() {
        assert_eq!(between(&[MAX_SAFE - 1], 1), None);
    }

    #[test]
    fn a_renumbered_column_is_one_gap_apart() {
        assert_eq!(
            renumbered(3).collect::<Vec<_>>(),
            vec![GAP, 2 * GAP, 3 * GAP]
        );
    }
}
