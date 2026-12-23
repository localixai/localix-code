//! The machine's world in a test: each effect carried out at once against the fake issuer
//! (`localixd_conformance::issuer`), what clients and browsers were answered kept, time moved by
//! hand. Every request's answer is delivered by [`World::pump`], so a test decides when the
//! network answers.

use std::collections::{BTreeMap, VecDeque};
use std::time::Duration;

use localixd_account::secrets::Secret;
use localixd_account::{
    Account, Answer, CallId, Effect, HttpId, Input, Page, PageId, Request, Response, Seed,
    Settings, Stored,
};
use localixd_conformance::issuer::{Issuer, Presented};
use localixd_contracts::ext::account::{AttemptId, AuthHow, AuthSnapshot, Issuer as IssuerUrl};
use localixd_contracts::time::Now;

pub(crate) const ISSUER: &str = "http://127.0.0.1:9";
pub(crate) const WALL_MS: u64 = 1_800_000_000_000;
/// The relay whose token the machine keeps.
pub(crate) const RELAY: &str = "https://relay.example";

pub(crate) struct World {
    pub(crate) account: Account,
    pub(crate) issuer: Issuer,
    pub(crate) now: Now,
    /// Extra wall-clock advance beyond monotonic `now` (simulating OS sleep/suspend).
    pub(crate) wall_sleep_ms: u64,
    /// Extra skew applied only to the issuer's clock (simulating genuine host clock drift).
    pub(crate) issuer_skew_ms: u64,
    pub(crate) answers: BTreeMap<CallId, Vec<Answer>>,
    pub(crate) pages: BTreeMap<PageId, Vec<Page>>,
    pub(crate) ports: BTreeMap<AttemptId, u16>,
    #[expect(
        clippy::option_option,
        reason = "the last save told, if any; a save of nothing forgets the sign-in"
    )]
    pub(crate) saved: Option<Option<Stored>>,
    pub(crate) told: Vec<AuthSnapshot>,
    /// Every relay token the shell was given, in order.
    pub(crate) relay: Vec<Option<Secret>>,
    pub(crate) log: Vec<String>,
    pub(crate) network: VecDeque<(HttpId, Request)>,
    /// What an address off the issuer answers (a picture's host), by address.
    pub(crate) elsewhere: BTreeMap<String, (u16, Vec<u8>)>,
    /// Every address off the issuer asked, in order.
    pub(crate) fetched: Vec<String>,
    calls: u64,
    seeds: u8,
}

/// Runs made so far: each machine a run of its own, as each start of the daemon is.
static RUNS: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);

pub(crate) fn settings() -> Settings {
    let run = RUNS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    Settings {
        issuer: IssuerUrl::try_from(ISSUER.to_owned()).unwrap(),
        wall_ms: WALL_MS,
        relay: Some(RELAY.to_owned()),
        run: Seed([run; 32]),
    }
}

impl World {
    pub(crate) fn new(loaded: Result<Option<Stored>, String>) -> Self {
        Self::with(settings(), loaded)
    }

    pub(crate) fn with(settings: Settings, loaded: Result<Option<Stored>, String>) -> Self {
        Self {
            account: Account::new(settings, loaded, Now::default()),
            issuer: Issuer::new(ISSUER),
            now: Now::default(),
            wall_sleep_ms: 0,
            issuer_skew_ms: 0,
            answers: BTreeMap::new(),
            pages: BTreeMap::new(),
            ports: BTreeMap::new(),
            saved: None,
            told: Vec::new(),
            relay: Vec::new(),
            log: Vec::new(),
            network: VecDeque::new(),
            elsewhere: BTreeMap::new(),
            fetched: Vec::new(),
            calls: 0,
            seeds: 0,
        }
    }

    /// Simulates the OS sleeping for `by`: real UTC wall time and the issuer's clock advance,
    /// while monotonic `self.now` pauses, and the shell passes the live wall clock to `Account`.
    #[allow(
        dead_code,
        reason = "each test binary that takes the model uses its own part of it"
    )]
    pub(crate) fn sleep_os(&mut self, by: Duration) {
        let ms = u64::try_from(by.as_millis()).unwrap();
        self.wall_sleep_ms = self.wall_sleep_ms.saturating_add(ms);
        let wall = WALL_MS
            .saturating_add(self.now.as_millis())
            .saturating_add(self.wall_sleep_ms);
        self.account.set_wall_ms(self.now, wall);
    }

    pub(crate) fn feed(&mut self, input: Input) {
        let mut out = Vec::new();
        let wall = WALL_MS
            .saturating_add(self.now.as_millis())
            .saturating_add(self.wall_sleep_ms);
        self.account.set_wall_ms(self.now, wall);
        self.account.on(self.now, input, &mut out);
        let mut follow = Vec::new();
        for effect in out {
            self.log.push(format!("{effect:?}"));
            match effect {
                Effect::Answer(call, answer) => self.answers.entry(call).or_default().push(answer),
                Effect::Http(id, request) => self.network.push_back((id, request)),
                Effect::Listen(attempt) => {
                    let port = 40_000 + u16::try_from(self.ports.len()).unwrap();
                    assert!(
                        self.ports.insert(attempt.clone(), port).is_none(),
                        "one port an attempt"
                    );
                    follow.push(Input::Listening {
                        attempt,
                        port: Ok(port),
                    });
                }
                Effect::Unlisten(attempt) => {
                    assert!(
                        self.ports.remove(&attempt).is_some(),
                        "Unlisten of a port not open"
                    );
                }
                Effect::Page(page, shown) => self.pages.entry(page).or_default().push(shown),
                Effect::Save(stored) => {
                    self.saved = Some(stored);
                    follow.push(Input::Saved(Ok(())));
                }
                Effect::Changed(snapshot) => self.told.push(*snapshot),
                Effect::Relay(token) => self.relay.push(token),
            }
        }
        for input in follow {
            self.feed(input);
        }
    }

    /// Every request in flight answered by the fake (or failed, when it is down), until none is.
    pub(crate) fn pump(&mut self) {
        while let Some((id, request)) = self.network.pop_front() {
            let answer = self.ask(&request);
            self.feed(Input::Http { id, answer });
        }
    }

    pub(crate) fn ask(&mut self, request: &Request) -> Result<Response, String> {
        if self.issuer.is_down() {
            return Err("connection refused".to_owned());
        }
        let Some(target) = request.url.strip_prefix(ISSUER) else {
            self.fetched.push(request.url.clone());
            let (status, body) = self
                .elsewhere
                .get(&request.url)
                .cloned()
                .unwrap_or((404, Vec::new()));
            return Ok(Response { status, body });
        };
        let method = if request.form.is_some() {
            "POST"
        } else {
            "GET"
        };
        let unix_s = (WALL_MS
            .saturating_add(self.now.as_millis())
            .saturating_add(self.wall_sleep_ms)
            .saturating_add(self.issuer_skew_ms))
            / 1000;
        let authorization = request
            .access
            .as_ref()
            .map(|token| format!("DPoP {}", token.expose()));
        let presented = Presented {
            authorization: authorization.as_deref(),
            dpop: request.dpop.as_ref().map(Secret::expose),
            again: false,
        };
        let (status, body) = self.issuer.answer(
            (method, target),
            request.form.as_deref().unwrap_or(""),
            presented,
            unix_s,
        );
        Ok(Response {
            status,
            body: body.into_bytes(),
        })
    }

    pub(crate) fn call(&mut self) -> CallId {
        self.calls += 1;
        CallId(self.calls)
    }

    pub(crate) fn begin(&mut self, how: AuthHow) -> CallId {
        let call = self.call();
        self.seeds = self.seeds.wrapping_add(1);
        self.feed(Input::Begin {
            call,
            how,
            seed: Seed([self.seeds; 32]),
        });
        call
    }

    /// The browser at the attempt's address, sent back to its port.
    pub(crate) fn browser(&mut self, page: u64) -> Option<PageId> {
        let attempt = self.account.snapshot().attempt?;
        let back = self.issuer.browser(&attempt.url)?;
        let query = back.split_once('?')?.1.to_owned();
        let params = query
            .split('&')
            .filter_map(|pair| pair.split_once('='))
            .map(|(name, value)| (name.to_owned(), unescape(value)))
            .collect();
        let page = PageId(page);
        self.feed(Input::Callback {
            attempt: attempt.attempt_id,
            page,
            params,
        });
        Some(page)
    }

    pub(crate) fn wait(&mut self, by: Duration) {
        let until = self.now.after(by);
        while let Some(due) = self.account.next_due().filter(|due| *due <= until) {
            self.now = due.max(self.now);
            self.feed(Input::Due);
            self.pump();
        }
        self.now = until;
    }

    pub(crate) fn last(&self, call: CallId) -> Option<&Answer> {
        self.answers.get(&call).and_then(|answers| answers.last())
    }
}

pub(crate) fn unescape(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut at = 0;
    while at < bytes.len() {
        if bytes[at] == b'%' && at + 2 < bytes.len() + 1 {
            out.push(
                u8::from_str_radix(std::str::from_utf8(&bytes[at + 1..at + 3]).unwrap(), 16)
                    .unwrap(),
            );
            at += 3;
        } else {
            out.push(bytes[at]);
            at += 1;
        }
    }
    String::from_utf8(out).unwrap()
}
