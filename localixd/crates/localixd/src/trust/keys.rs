//! Enrolment keys (`docs/trust.md`, "Enrolment keys"): one made on a device of the log, and this
//! machine joining with one. A key names the entry that added it, so the machine that joins with
//! it knows its log from any other the relay may show: the first log a machine reads carries no
//! proof of its own that it is the account's.

use std::sync::Arc;

use localixd_contracts::ext::trust::TrustEnrollKeyResult;
use localixd_contracts::time::Timestamp;
use localixd_core::AccountAnswer;
use localixd_e2e::device::DeviceKey;
use localixd_trust::{
    Body, DeviceRecord, EnrollKey, EnrollToken, Enrolment, KeyId, Limit, State, Text,
    enroll_key_text, read_enroll_key,
};

use super::api::{machine_id, refused};
use super::fetch::{SIGNED_OUT, STOPPED};
use super::keeper::Keeper;
use super::store::{Kept, ProblemKind};

/// How long an enrolment key may be used when the call does not say: an hour.
const KEY_TTL: u64 = 3600;
/// The longest an enrolment key may be used: a day.
const KEY_TTL_MOST: u64 = 86_400;
/// What a key the log does not hold, or holds used, is told.
const NO_KEY: &str = "the account's trust log holds no such key, or it was used";
/// What a machine in a log is told of a key that log never held.
const MEMBER_ELSEWHERE: &str = "this machine is a device of a trust log already, and that log \
                                never held this key: the key is another account's, or the relay \
                                showed this machine another log than the account's. Compare \
                                localixd devices here and where the key was made; localixd \
                                devices trust-reset starts this machine over";
/// What a machine shown a log that is not the key's says, until the person starts it over.
const ANOTHER_LOG: &str = "the relay showed another trust log than the one this enrolment key was \
                           made in, or the key is another account's: this machine joined nothing \
                           (localixd devices trust-reset starts it over)";
/// What a machine is told whose key could be checked against no log.
const KEY_ALONE: &str = "The key was not used: give it again. This machine does not ask to join \
                         without it, unless localixd devices join says so";

impl Keeper {
    /// `trust/join`: with an enrolment key, this machine's entry signed by it; without, a
    /// request a person approves on a device of the log. A machine given a key asks no more by
    /// itself, whatever came of the key, until a person has it ask with none: the relay alone
    /// says which log it would ask to be let into. A text that is no key is refused first and
    /// changes nothing. Signed out the call is refused, and which of the two it was is kept for
    /// the sign-in to come: `localixd login` says so before it begins one.
    pub(super) async fn join_asked(
        &mut self,
        key: Option<&str>,
    ) -> Result<AccountAnswer, AccountAnswer> {
        let token = (key.map(read_enroll_key).transpose())
            .map_err(|error| AccountAnswer::Unusable(error.to_string()))?;
        if self.subject.is_none() {
            self.keyed(token.is_some()).await;
            return Err(refused(SIGNED_OUT));
        }
        if token.is_none() {
            self.keyed(false).await;
        } else if !self.member() {
            self.withdraw().await;
            self.keyed(true).await;
        }
        let read = self.sync().await;
        let Some(token) = token else {
            if !self.member() {
                self.join().await.map_err(|why| refused(&why))?;
            }
            return Ok(self.trust());
        };
        if self.kept.stopped() {
            return Err(refused(STOPPED));
        }
        if self.kept.log.holds(&token.entry) {
            return if self.member() {
                Ok(self.trust())
            } else {
                self.join_with(&token).await
            };
        }
        // Not the key's log. That a log left the key out is known only of one read to its end.
        let copied = self.enrolment(&token.key).is_some();
        if let (false, Err(why)) = (copied, read) {
            return Err(refused(&format!("{why}. {KEY_ALONE}")));
        }
        if self.member() && !copied {
            return Err(refused(MEMBER_ELSEWHERE));
        }
        self.disown().await;
        Err(refused(ANOTHER_LOG))
    }

    /// The entry of `key` in the log kept here.
    fn enrolment(&self, key: &DeviceKey) -> Option<&Enrolment> {
        (self.kept.log.state())?
            .enrolments()
            .get(&KeyId::of(&key.public()))
    }

    /// Keeps whether this machine was given a key and joins by one alone.
    pub(super) async fn keyed(&mut self, by_key: bool) {
        if self.kept.by_key != by_key {
            self.kept.by_key = by_key;
            self.changed().await;
        }
    }

    /// This machine's own request to join, made as it signed in, ends: it joins by a key.
    async fn withdraw(&mut self) {
        if let Some(joining) = self.joining.as_mut() {
            let out = joining.machine.cancel();
            self.carry_newcomer(out).await;
        }
    }

    /// The relay showed a log that is not the key's: nothing of that log is kept, and it is read
    /// no more until the person starts it over, so this machine neither waits to be let into it
    /// nor lets a device of it in.
    async fn disown(&mut self) {
        self.kept = Kept {
            account: self.subject.clone().unwrap_or_default(),
            ..Kept::default()
        };
        self.problem(ProblemKind::Conflict, ANOTHER_LOG.to_owned())
            .await;
    }

    /// This machine's entry, signed by the key of `token`, which the log kept here holds.
    async fn join_with(&mut self, token: &EnrollToken) -> Result<AccountAnswer, AccountAnswer> {
        let usable = (self.enrolment(&token.key)).filter(|key| key.consumed_by.is_none());
        let usable = usable.ok_or_else(|| refused(NO_KEY))?;
        if usable.key.expires_at.saturating_mul(1000) <= crate::clock::unix_millis() {
            return Err(refused("the enrolment key ran out: make another"));
        }
        let log = self.kept.log.state().map(State::log);
        let log = log.ok_or_else(|| refused("the account has no trust log yet"))?;
        let (name, platform) = super::fetch::names().await.map_err(AccountAnswer::Failed)?;
        let record = DeviceRecord::signed(&self.device, &log, self.noise, name, platform);
        match self.append(Body::AddDevice(record), &token.key).await {
            Ok(_seq) => Ok(self.trust()),
            Err(why) => Err(refused(&why)),
        }
    }

    /// `trust/enrollKey`: a key made and written to the log, its text said this once.
    pub(super) async fn enroll_key(
        &mut self,
        label: &str,
        ttl: Option<u64>,
    ) -> Result<AccountAnswer, AccountAnswer> {
        let label = Text::new(label, Limit::Label)
            .map_err(|error| AccountAnswer::Unusable(format!("the label: {error}")))?;
        let ttl = ttl.unwrap_or(KEY_TTL);
        if ttl == 0 || ttl > KEY_TTL_MOST {
            return Err(AccountAnswer::Unusable(
                "an enrolment key is used within a day: 1 to 86400 seconds".to_owned(),
            ));
        }
        if !self.member() {
            return Err(refused("this machine is not in the account's trust log"));
        }
        let key =
            DeviceKey::generate().map_err(|error| AccountAnswer::Failed(error.to_string()))?;
        let expires_at = (crate::clock::unix_millis() / 1000).saturating_add(ttl);
        let entry = Body::EnrollKey(EnrollKey {
            key: key.public(),
            expires_at,
            label,
        });
        let signer = Arc::clone(&self.device);
        self.append(entry, &signer)
            .await
            .map_err(|why| refused(&why))?;
        // The entry as this machine holds it, never by the place the relay answered.
        let held = (self.enrolment(&key)).and_then(|held| self.kept.log.hash_at(held.added_seq));
        let held = held.ok_or_else(|| AccountAnswer::Failed("the key's entry".to_owned()))?;
        let device = machine_id(&KeyId::of(&key.public()))
            .ok_or_else(|| AccountAnswer::Failed("the key's id".to_owned()))?;
        let expires =
            Timestamp::from_unix_millis(expires_at.saturating_mul(1000)).ok_or_else(|| {
                AccountAnswer::Failed("the key's end is past the year 9999".to_owned())
            })?;
        Ok(AccountAnswer::EnrollKey(Box::new(TrustEnrollKeyResult {
            device,
            key: enroll_key_text(&key, &held).to_string(),
            expires_at: expires,
            meta: None,
        })))
    }
}
