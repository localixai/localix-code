//! What a page is asking its own site for, and until when an act of the agent's waits for it
//! (TERM-136): the page's fetches and XHRs as the system's web view tells them (`plugins/macos`,
//! `pages/requests.rs`), each from its start to its end. Only the page's own site counts: another's
//! (ads, analytics) never ends and is not the page's content. Only what began with the act or after
//! it counts, and a request repeated at a steady pace (a poll, a heartbeat) is the page living, not
//! answering. A wait ends with the last answer, as the page goes on to another document, or at its
//! longest. The rules are the ones a held Chrome tab is watched by
//! (`apps/chrome/src/hands/page-watch.ts`). Pure: the times are given, and who waits is a number
//! handed back once its wait is over.

use std::collections::{HashMap, VecDeque};
use std::time::{Duration, Instant};

use url::{Host, Url};

/// How long a request of the page's own site is waited for.
pub(crate) const OWN: Duration = Duration::from_secs(4);
/// A request this soon after an act began is the act's, never taken for a poll: the same button
/// pressed again and again asks at a steady pace too.
const CAUSED: Duration = Duration::from_secs(1);
/// Two starts nearer than this are one moment, not a pace.
const PACE: Duration = Duration::from_millis(50);
/// The most shapes of request whose pace is kept.
const MOST_SHAPES: usize = 200;

/// The site of an address, by the last two labels of its host: enough to tell a page's own from
/// another's; none for an address with no host.
fn site(url: &str) -> Option<String> {
    let url = Url::parse(url).ok()?;
    match url.host()? {
        Host::Domain(name) => {
            let mut labels: Vec<&str> = name.rsplitn(3, '.').take(2).collect();
            labels.reverse();
            Some(labels.join("."))
        }
        address => Some(address.to_string()),
    }
}

/// A request's method and address with each number blurred: what a poll repeats.
fn shape(method: &str, url: &str) -> String {
    let mut shape = format!("{method} ");
    let mut number = false;
    for c in url.chars() {
        let digit = c.is_ascii_digit();
        if !digit {
            shape.push(c);
        } else if !number {
            shape.push('#');
        }
        number = digit;
    }
    shape
}

/// The last starts of the requests of one shape, and whether they came at a steady pace.
#[derive(Debug)]
struct Pace {
    shape: String,
    starts: VecDeque<Instant>,
    steady: bool,
}

impl Pace {
    /// One more start, at `now`: steady from the third on, when the last two gaps are within half
    /// of each other, and from then on for good.
    fn started(&mut self, now: Instant) {
        if self.starts.len() == 3 {
            self.starts.pop_front();
        }
        self.starts.push_back(now);
        if let [a, b, c] = *self.starts.make_contiguous() {
            let (before, last) = (b.duration_since(a), c.duration_since(b));
            self.steady |=
                before >= PACE && last >= PACE && before.abs_diff(last) <= before.max(last) / 2;
        }
    }
}

/// One page's requests.
#[derive(Debug, Default)]
pub(crate) struct Requests {
    /// When the last act began.
    act: Option<Instant>,
    /// The requests out, by the view's number of each, with their starts.
    out: HashMap<u64, Instant>,
    /// The shapes asked for, the one asked last at the end.
    paces: VecDeque<Pace>,
    /// Who waits for the answers.
    waiting: Vec<u64>,
}

impl Requests {
    /// An act begins: what the page asks for from here on is the act's.
    pub(crate) fn acting(&mut self, now: Instant) {
        self.act = Some(now);
    }

    /// The page, at `page`, sent request `load` to `url`.
    pub(crate) fn sent(
        &mut self,
        page: &str,
        load: u64,
        (method, url): (&str, &str),
        now: Instant,
    ) {
        let own = site(url);
        if own.is_none() || own != site(page) {
            return;
        }
        let caused = self
            .act
            .is_some_and(|act| now.duration_since(act) <= CAUSED);
        if !self.polled(shape(method, url), now) || caused {
            self.out.insert(load, now);
        }
    }

    /// Whether requests of `shape`, one more of them started at `now`, are a poll's.
    fn polled(&mut self, shape: String, now: Instant) -> bool {
        let known = self.paces.iter().position(|pace| pace.shape == shape);
        let mut pace = known
            .and_then(|at| self.paces.remove(at))
            .unwrap_or_else(|| Pace {
                shape,
                starts: VecDeque::new(),
                steady: false,
            });
        pace.started(now);
        let steady = pace.steady;
        if self.paces.len() == MOST_SHAPES {
            self.paces.pop_front();
        }
        self.paces.push_back(pace);
        steady
    }

    /// How long from `now` the act's requests are still worth waiting for; none when each is
    /// answered, or was waited for long enough.
    fn left(&self, now: Instant) -> Option<Duration> {
        let act = self.act?;
        let last = self.out.values().filter(|sent| **sent >= act).max()?;
        (*last + OWN)
            .checked_duration_since(now)
            .filter(|left| !left.is_zero())
    }

    /// `ask` waits for what the act had the page ask for: how long at most, or none when there is
    /// nothing to wait for.
    pub(crate) fn wait(&mut self, ask: u64, now: Instant) -> Option<Duration> {
        let left = self.left(now)?;
        self.waiting.push(ask);
        Some(left)
    }

    /// Request `load` ended: whose wait is over with it.
    pub(crate) fn ended(&mut self, load: u64, now: Instant) -> Vec<u64> {
        if self.out.remove(&load).is_none() || self.left(now).is_some() {
            return Vec::new();
        }
        std::mem::take(&mut self.waiting)
    }

    /// Wait `ask` came to its longest: whether it still waited.
    pub(crate) fn late(&mut self, ask: u64) -> bool {
        let waited = self.waiting.len();
        self.waiting.retain(|one| *one != ask);
        self.waiting.len() < waited
    }

    /// The page went on to another document: what the one before asked for is nobody's now, and
    /// who waited for it.
    pub(crate) fn committed(&mut self) -> Vec<u64> {
        self.out.clear();
        self.paces.clear();
        std::mem::take(&mut self.waiting)
    }
}

#[cfg(test)]
#[path = "requests_tests.rs"]
mod tests;
