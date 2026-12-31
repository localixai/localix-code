//! The few likeliest of many, in order: all a search goes on with.

/// The `most` greatest of what is given, each with its place, the greatest first.
#[derive(Debug, Default)]
pub(super) struct Best<T>(pub(super) Vec<(f32, T)>);

impl<T> Best<T> {
    pub(super) fn offer(&mut self, most: usize, likely: f32, what: T) {
        let least = self.0.last().map_or(f32::NEG_INFINITY, |least| least.0);
        if self.0.len() == most && likely <= least {
            return;
        }
        let at = self.0.iter().position(|other| likely > other.0);
        self.0.insert(at.unwrap_or(self.0.len()), (likely, what));
        self.0.truncate(most);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_best_are_kept_in_order_and_the_first_of_two_alike() {
        let mut best = Best(Vec::new());
        for (likely, what) in [(1.0, 'a'), (3.0, 'b'), (2.0, 'c'), (3.0, 'd'), (0.5, 'e')] {
            best.offer(3, likely, what);
        }
        assert_eq!(best.0, [(3.0, 'b'), (3.0, 'd'), (2.0, 'c')]);
    }
}
