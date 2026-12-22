//! Which of a page's requests an act waits for, and until when.

use std::time::{Duration, Instant};

use super::{OWN, Requests};

const PAGE: &str = "https://www.shop.test/cart";

/// A page's requests on a clock of the test's, an act begun at its start.
struct Rig {
    requests: Requests,
    now: Instant,
}

impl Rig {
    fn new() -> Self {
        let now = Instant::now();
        let mut requests = Requests::default();
        requests.acting(now);
        Self { requests, now }
    }

    fn pass(&mut self, ms: u64) {
        self.now += Duration::from_millis(ms);
    }

    fn act(&mut self) {
        self.requests.acting(self.now);
    }

    fn sent(&mut self, load: u64, url: &str) {
        self.requests.sent(PAGE, load, ("GET", url), self.now);
    }

    fn ended(&mut self, load: u64) -> Vec<u64> {
        self.requests.ended(load, self.now)
    }

    fn wait(&mut self, ask: u64) -> Option<Duration> {
        self.requests.wait(ask, self.now)
    }
}

#[test]
fn an_act_waits_until_each_of_its_requests_ended() {
    let mut rig = Rig::new();
    rig.sent(1, "https://api.shop.test/pay");
    rig.sent(2, "https://www.shop.test/cart/7");
    assert_eq!(rig.wait(9), Some(OWN));
    assert!(rig.ended(1).is_empty());
    assert_eq!(rig.ended(2), [9]);
    assert!(rig.ended(2).is_empty());
    assert_eq!(rig.wait(10), None);
}

#[test]
fn an_act_that_asked_for_nothing_waits_for_nothing() {
    let mut rig = Rig::new();
    assert_eq!(rig.wait(9), None);
    assert!(rig.ended(4).is_empty());
}

#[test]
fn a_request_from_before_the_act_is_not_the_acts() {
    let mut rig = Rig::new();
    rig.sent(1, "https://www.shop.test/slow");
    rig.pass(10);
    rig.act();
    assert_eq!(rig.wait(9), None);
    rig.sent(2, "https://www.shop.test/pay");
    assert_eq!(rig.wait(9), Some(OWN));
    assert_eq!(rig.ended(2), [9]);
}

#[test]
fn only_the_pages_own_site_is_waited_for() {
    for other in [
        "https://stats.example/collect",
        "https://shop.example/pay",
        "https://127.0.0.1/pay",
        "blob:https://www.shop.test/1",
        "no address",
    ] {
        let mut rig = Rig::new();
        rig.sent(1, other);
        assert_eq!(rig.wait(9), None, "{other}");
    }
    let asks = |page: &str, url: &str| {
        let (mut requests, now) = (Requests::default(), Instant::now());
        requests.acting(now);
        requests.sent(page, 1, ("GET", url), now);
        requests.wait(9, now).is_some()
    };
    assert!(asks("http://localhost:3000/", "http://localhost:8080/api"));
    assert!(asks("http://192.168.1.20/", "http://192.168.1.20:81/api"));
    assert!(!asks("http://192.168.1.20/", "http://10.0.1.20/api"));
    assert!(!asks("about:blank", "about:blank"));
}

#[test]
fn a_request_is_waited_for_so_long_and_no_longer() {
    let mut rig = Rig::new();
    rig.sent(1, "https://www.shop.test/stream");
    rig.pass(1000);
    assert_eq!(rig.wait(9), Some(OWN - Duration::from_secs(1)));
    assert!(rig.requests.late(9));
    assert!(!rig.requests.late(9), "a wait ends once");
    rig.pass(3000);
    assert_eq!(rig.wait(10), None);
    assert!(rig.ended(1).is_empty());
}

#[test]
fn a_poll_is_not_waited_for() {
    let mut rig = Rig::new();
    for load in 0..3 {
        rig.sent(load, &format!("https://www.shop.test/news?t={load}7"));
        rig.ended(load);
        rig.pass(5000);
    }
    rig.act();
    rig.pass(1001);
    rig.sent(5, "https://www.shop.test/news?t=12345");
    assert_eq!(rig.wait(9), None);
    // What the act asks for meanwhile is.
    rig.sent(6, "https://www.shop.test/search?q=shoes");
    assert_eq!(rig.wait(9), Some(OWN));
}

#[test]
fn the_same_press_at_a_steady_pace_is_no_poll() {
    let mut rig = Rig::new();
    for load in 0..4 {
        rig.act();
        rig.sent(load, "https://www.shop.test/next");
        assert_eq!(rig.wait(load), Some(OWN));
        assert_eq!(rig.ended(load), [load]);
        rig.pass(3000);
    }
}

#[test]
fn a_page_that_went_on_ends_every_wait() {
    let mut rig = Rig::new();
    rig.sent(1, "https://www.shop.test/pay");
    assert!(rig.wait(9).is_some());
    assert!(rig.wait(10).is_some());
    assert_eq!(rig.requests.committed(), [9, 10]);
    assert_eq!(rig.wait(11), None);
}
