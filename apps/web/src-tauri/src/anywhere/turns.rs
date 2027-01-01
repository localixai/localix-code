//! What the window is open over: each opening has a number, by which its page says which one it leaves. Pure.

#[derive(Debug, Default)]
pub(super) struct Turns {
    /// The number of the last one.
    last: u64,
    /// The one the window is open by; none, it is folded.
    front: Option<u64>,
}

impl Turns {
    /// It opens, whatever stood.
    pub(super) fn opens(&mut self) -> u64 {
        self.last += 1;
        self.front = Some(self.last);
        self.last
    }

    pub(super) fn leaves(&mut self) {
        self.front = None;
    }

    pub(super) const fn front(&self) -> Option<u64> {
        self.front
    }

    pub(super) const fn is_open(&self) -> bool {
        self.front.is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::Turns;

    #[test]
    fn each_opening_is_another_one() {
        let mut turns = Turns::default();
        let first = turns.opens();
        assert_eq!(turns.front(), Some(first));
        turns.leaves();
        assert!(!turns.is_open());
        assert!(turns.opens() > first && turns.is_open());
    }
}
