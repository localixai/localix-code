//! The relay's copy of the log, read and grown (`docs/link.md`, "The trust log"): `GET
//! /v1/log?after=<seq>` a page at a time until this machine holds what the relay does, and `POST
//! /v1/log` for an entry this machine signs, built again on the new head when another device
//! wrote first (`409`). Only continuations are taken: anything else stops the log as a conflict
//! for the person to settle. The token is never written anywhere.

use localixd_account::secrets::Secret;
use localixd_core::{Level, Log as Said};
use localixd_e2e::device::DeviceKey;
use localixd_trust::relay::{PAGE_ENTRIES, Page, entry_body, read_error, read_page, read_tip};
use localixd_trust::sas::Rid;
use localixd_trust::{
    Body, DeviceRecord, Entry, Head, KeyId, Limit, Log, LogId, MAX_ENTRIES, Standing, Text,
};

use super::keeper::Keeper;
use super::store::ProblemKind;

/// The most bytes of one page: 256 entries of at most 1 KiB, in base64url, with room.
const PAGE_MOST: u64 = 512 * 1024;
/// The most bytes of the relay's answer to an entry.
const ANSWER_MOST: u64 = 4 * 1024;
/// What a relay whose store is down (503) says: nothing is wrong with the log, it is asked
/// again on the next tip or the next use.
const STORE_DOWN: &str = "the relay's store is down (503): try again in a moment";
/// How many times an entry is built again on a newer head before the call gives up.
const TRIES: usize = 4;
/// What a call is told while signed out.
pub(super) const SIGNED_OUT: &str =
    "not signed in: localixd login signs this machine in to its account";
/// What a call is told while the log is stopped.
pub(super) const STOPPED: &str =
    "the trust log is stopped by a problem: localixd devices trust-reset starts it over";

/// The relay's reason for an add whose enrolment request is no longer live.
const ENROLLMENT: &str = "enrollment";

/// Why an entry was not taken.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Unposted {
    /// The enrolment request it finishes is no longer live at the relay (cancelled, timed out):
    /// nothing was written (`400 {"error":"enrollment"}`).
    Ended,
    /// The relay refused it by the log's rules, in its words.
    Refused(String),
    /// It could not be posted: signed out, the log stopped, this machine's own copy of the log
    /// refused it, the relay unreachable.
    Failed(String),
}

impl Unposted {
    /// Why, in words.
    pub(super) fn words(self) -> String {
        match self {
            Self::Ended => "the request was no longer live at the relay".to_owned(),
            Self::Refused(why) => format!("the relay refused the entry: {why}"),
            Self::Failed(why) => why,
        }
    }
}

/// What the relay made of an entry.
enum Posted {
    /// Taken at this place.
    Taken(u64),
    /// Another entry was written first.
    Behind,
    /// Refused, in the relay's words.
    Refused(String),
}

impl Keeper {
    /// Where this machine stands with a device of the account that says `head`: a log further on
    /// is read first; one the relay will not serve, or not in this history, is a split.
    pub(super) async fn peer(&mut self, head: Head) -> Standing {
        let mut standing = self.kept.log.standing(&head);
        if standing == Standing::Behind && self.sync().await.is_ok() {
            standing = self.kept.log.standing(&head);
            if standing == Standing::Behind {
                standing = Standing::Split;
            }
        }
        if standing == Standing::Split {
            let words = format!(
                "another device of the account holds entry {} of the log as this machine does \
                 not: the relay showed two logs",
                head.seq
            );
            self.problem(ProblemKind::Split, words).await;
        }
        standing
    }

    /// Reads the relay's log until this machine holds it all. Signed in to an account with no
    /// log, writes the first entry. `Err` only when the relay could not be read, which the log's
    /// state then says until a read succeeds.
    pub(super) async fn sync(&mut self) -> Result<(), String> {
        let outcome = self.read_all().await;
        let unread = outcome.as_ref().err().filter(|_| self.subject.is_some());
        if unread != self.unread.as_ref() {
            self.unread = unread.cloned();
            self.publish().await;
        }
        outcome
    }

    /// The reading [`Self::sync`] does.
    async fn read_all(&mut self) -> Result<(), String> {
        // By account the log is nobody's business here: never read, never begun, never joined.
        if !self.by_log || self.kept.problem.is_some() || self.subject.is_none() {
            return Ok(());
        }
        let token = self.token_now().ok_or_else(|| SIGNED_OUT.to_owned())?;
        let before = self.kept.log.seq();
        let pages = usize::try_from(MAX_ENTRIES).unwrap_or(usize::MAX) / PAGE_ENTRIES + 2;
        let mut outcome = Ok(());
        for _ in 0..pages {
            let page = match self.page(&token, self.kept.log.seq()).await {
                Ok(page) => page,
                Err(why) => {
                    let said = Said::new(Level::Warn, "trust.unread").with("error", why.clone());
                    self.log.write(&said);
                    outcome = Err(why);
                    break;
                }
            };
            if page.head.log.is_none() {
                if self.kept.log.seq() > 0 {
                    let words = "the relay holds no log, and this machine holds one".to_owned();
                    self.problem(ProblemKind::Conflict, words).await;
                    break;
                }
                match self.genesis(&token).await {
                    Ok(true) => break,
                    // Another device wrote the first entry: read it.
                    Ok(false) => continue,
                    Err(why) => {
                        outcome = Err(why);
                        break;
                    }
                }
            }
            match self.kept.log.sync(page.head, page.entries) {
                Ok(_grew) => {}
                Err(conflict) => {
                    let words = format!("the relay's log does not continue this one: {conflict}");
                    self.problem(ProblemKind::Conflict, words).await;
                    break;
                }
            }
            if !page.more {
                break;
            }
        }
        if self.kept.log.seq() != before {
            self.changed().await;
        }
        outcome
    }

    /// One page of the relay's log after `after`.
    async fn page(&self, token: &Secret, after: u64) -> Result<Page, String> {
        let url = self.relay.log(after);
        let answered = self.http.get_bearer(&url, token.expose(), PAGE_MOST).await;
        let (status, body) = answered.map_err(|error| format!("the relay: {error}"))?;
        match status {
            200 => read_page(&body).ok_or_else(|| "the relay's log does not read".to_owned()),
            401 => {
                self.renew.refused(token.expose());
                Err("the relay refused the account's token (401)".to_owned())
            }
            503 => Err(STORE_DOWN.to_owned()),
            status => Err(format!("the relay answered {status}")),
        }
    }

    /// Writes the account's first entry, this machine its first device: `true` once taken,
    /// `false` when another device's came first.
    async fn genesis(&mut self, token: &Secret) -> Result<bool, String> {
        let mut id = [0; 16];
        localixd_e2e::random(&mut id).map_err(|error| error.to_string())?;
        let log = LogId::from_bytes(id);
        let (name, platform) = names().await?;
        let record = DeviceRecord::signed(&self.device, &log, self.noise, name, platform);
        let entry = Log::genesis(log, record).sign(&self.device);
        match self.post(token, &entry, None).await? {
            Posted::Taken(_) => {
                self.kept
                    .log
                    .append(entry)
                    .map_err(|conflict| conflict.to_string())?;
                let said = Said::new(Level::Info, "trust.genesis").with("log", log.to_string());
                self.log.write(&said);
                Ok(true)
            }
            Posted::Behind => Ok(false),
            Posted::Refused(why) => Err(why),
        }
    }

    /// Appends `body`, signed by `signer` (this machine's key, or an enrolment key), to the log
    /// here and at the relay: checked by the log's rules first, built again on a newer head
    /// when another device wrote first. Answers the entry's place.
    pub(super) async fn append(&mut self, body: Body, signer: &DeviceKey) -> Result<u64, String> {
        self.append_for(body, signer, None)
            .await
            .map_err(Unposted::words)
    }

    /// [`Self::append`], for the add that finishes the enrolment request `rid` when one is
    /// named: the relay writes the add and the request's end in one act, and refuses it when the
    /// request is no longer live ([`Unposted::Ended`]).
    pub(super) async fn append_for(
        &mut self,
        body: Body,
        signer: &DeviceKey,
        rid: Option<&Rid>,
    ) -> Result<u64, Unposted> {
        let failed = |why: &str| Unposted::Failed(why.to_owned());
        if self.kept.problem.is_some() {
            return Err(failed(STOPPED));
        }
        let token = self.token_now().ok_or_else(|| failed(SIGNED_OUT))?;
        for _ in 0..TRIES {
            let signer_id = KeyId::of(&signer.public());
            let unsigned = (self.kept.log.next(signer_id, body.clone()))
                .ok_or_else(|| failed("the account has no trust log yet"))?;
            let entry = unsigned.sign(signer);
            let mut grown = self.kept.log.clone();
            (grown.append(entry.clone()))
                .map_err(|conflict| Unposted::Failed(conflict.to_string()))?;
            match self
                .post(&token, &entry, rid)
                .await
                .map_err(Unposted::Failed)?
            {
                Posted::Taken(seq) => {
                    self.kept.log = grown;
                    self.changed().await;
                    return Ok(seq);
                }
                Posted::Behind => self.sync().await.map_err(Unposted::Failed)?,
                Posted::Refused(why) if rid.is_some() && why == ENROLLMENT => {
                    return Err(Unposted::Ended);
                }
                Posted::Refused(why) => return Err(Unposted::Refused(why)),
            }
            if self.kept.problem.is_some() {
                return Err(failed(STOPPED));
            }
        }
        Err(failed(
            "the log kept changing while this entry was written: try again",
        ))
    }

    /// Posts one entry to the relay, naming the request it finishes when there is one.
    async fn post(
        &self,
        token: &Secret,
        entry: &Entry,
        rid: Option<&Rid>,
    ) -> Result<Posted, String> {
        let url = self.relay.log_post();
        let body = entry_body(entry, rid);
        let answered = (self.http)
            .post_json_bearer(&url, token.expose(), body.as_bytes(), ANSWER_MOST)
            .await;
        let (status, answer) = answered.map_err(|error| format!("the relay: {error}"))?;
        match status {
            201 => {
                let (seq, _head) = read_tip(&answer)
                    .ok_or_else(|| "the relay's answer does not read".to_owned())?;
                Ok(Posted::Taken(seq))
            }
            409 => Ok(Posted::Behind),
            400 => Ok(Posted::Refused(
                read_error(&answer).unwrap_or_else(|| "no reason given".to_owned()),
            )),
            401 => {
                self.renew.refused(token.expose());
                Err("the relay refused the account's token (401)".to_owned())
            }
            503 => Err(STORE_DOWN.to_owned()),
            status => Err(format!("the relay answered {status}")),
        }
    }
}

/// This machine's name and platform as the log records them: its name as clients see it,
/// or `localixd` when none reads; the system as Rust names it.
pub(super) async fn names() -> Result<(Text, Text), String> {
    let name = crate::machine::facts()
        .await
        .and_then(|facts| Text::new(facts.name.as_str(), Limit::Name).ok());
    let name = match name {
        Some(name) => name,
        None => Text::new("localixd", Limit::Name).map_err(|error| error.to_string())?,
    };
    let platform = Text::new(std::env::consts::OS, Limit::Platform)
        .map_err(|error| format!("the platform's name: {error}"))?;
    Ok((name, platform))
}
