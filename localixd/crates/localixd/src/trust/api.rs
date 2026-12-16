//! The `_ai.localix/trust/*` calls as the keeper answers them (`docs/trust.md`, "Commands and
//! calls"), and the log as a client reads it ([`Keeper::state`]). The core has already held each
//! call to `devices.manage` (S1) and its params to their shapes; what only the log can say is
//! said here: a code that matches no request, a device that is not in the log, a key used.

use localixd_contracts::ext::machines::MachineId;
use localixd_contracts::ext::roles::RoleGrant;
use localixd_contracts::ext::trust::{
    RequestId, TrustApproveResult, TrustEnrollKeyResult, TrustRequest, TrustRequestsResult,
};
use localixd_contracts::ids::DeviceId;
use localixd_contracts::time::Timestamp;
use localixd_contracts::wire::base64::encode_url;
use localixd_core::{AccountAnswer, TrustAsk};
use localixd_e2e::KeyPair;
use localixd_e2e::device::DeviceKey;
use localixd_trust::sas::{Code, Rid};
use localixd_trust::{
    Body, DeviceRecord, EnrollKey, KeyId, Limit, Text, enroll_key_text, hex, read_enroll_key,
};

use super::enrol::{request_id, requester};
use super::fetch::SIGNED_OUT;
use super::keeper::Keeper;
use super::store::Kept;

/// How long an enrolment key may be used when the call does not say: an hour.
const KEY_TTL: u64 = 3600;
/// The longest an enrolment key may be used: a day.
const KEY_TTL_MOST: u64 = 86_400;

impl Keeper {
    /// Answers one call.
    pub(super) async fn ask(&mut self, call: TrustAsk) -> AccountAnswer {
        let answered = match call {
            TrustAsk::State => Ok(self.trust()),
            TrustAsk::Requests => Ok(self.requests().await),
            TrustAsk::Approve { code, rid, grant } => {
                self.approve(&code, rid.as_ref().map(RequestId::as_str), grant)
                    .await
            }
            TrustAsk::Deny(rid) => self.deny(rid.as_str()).await,
            TrustAsk::Remove(device) => self.change(Body::Remove, &device).await,
            TrustAsk::Rename { device, name } => match Text::new(&name, Limit::Name) {
                Ok(name) => self.change(|id| Body::Rename(id, name), &device).await,
                Err(error) => Err(AccountAnswer::Unusable(format!("the name: {error}"))),
            },
            TrustAsk::Join { enroll_key } => self.join_asked(enroll_key.as_deref()).await,
            TrustAsk::EnrollKey { label, ttl_seconds } => {
                self.enroll_key(&label, ttl_seconds).await
            }
            TrustAsk::Reset => Ok(self.reset().await),
        };
        answered.unwrap_or_else(|refused| refused)
    }

    fn trust(&self) -> AccountAnswer {
        AccountAnswer::Trust(Box::new(self.state()))
    }

    /// The requests waiting here, each one not yet answered answered now: this is the moment a
    /// person is shown it, and the requesting device shows its code from then on.
    async fn requests(&mut self) -> AccountAnswer {
        let now = self.clock();
        let rids: Vec<Rid> = self.approvers.keys().copied().collect();
        for rid in rids {
            let Ok(ephemeral) = KeyPair::generate() else {
                continue;
            };
            if let Some(approver) = self.approvers.get_mut(&rid) {
                let out = approver.shown(now, &self.device, ephemeral);
                self.carry_approver(rid, out).await;
            }
        }
        let requests = (self.approvers.values())
            .filter_map(|approver| {
                let request = approver.request();
                Some(TrustRequest {
                    rid: request_id(&request.rid)?,
                    device: machine_id(&requester(approver))?,
                    name: request.name.as_str().to_owned(),
                    platform: request.platform.as_str().to_owned(),
                    ready: approver.verifying(),
                })
            })
            .collect();
        AccountAnswer::Requests(Box::new(TrustRequestsResult {
            requests,
            meta: None,
        }))
    }

    /// The person typed `typed`: the request it matches is approved; with no request named and
    /// none matching, every request ready ends (`mismatch`), as a guess must not be tried again.
    async fn approve(
        &mut self,
        typed: &str,
        rid: Option<&str>,
        grant: Option<Box<RoleGrant>>,
    ) -> Result<AccountAnswer, AccountAnswer> {
        let code = Code::parse(typed)
            .ok_or_else(|| AccountAnswer::Unusable("a code is six digits".to_owned()))?;
        let ready: Vec<Rid> = (self.approvers.iter())
            .filter(|(each, approver)| {
                approver.verifying() && rid.is_none_or(|rid| encode_url(*each) == rid)
            })
            .map(|(each, _)| *each)
            .collect();
        if ready.is_empty() {
            return Err(refused(match rid {
                Some(_) => "no such request ready: localixd devices requests shows them",
                None => "no request is ready: localixd devices requests shows them",
            }));
        }
        let matched = ready.iter().copied().find(|each| {
            self.approvers
                .get(each)
                .is_some_and(|approver| approver.matches(code))
        });
        let tried = matched.map_or(ready, |matched| vec![matched]);
        let mut added = None;
        let mut failed = None;
        for each in tried {
            if let Some(approver) = self.approvers.get_mut(&each) {
                let joined = machine_id(&requester(approver))
                    .map(|id| (id, approver.request().name.as_str().to_owned()));
                let out = approver.approve(code);
                let outcome = self.carry_approver(each, out).await;
                if outcome.added {
                    added = added.or(joined);
                }
                failed = failed.or(outcome.failed);
            }
        }
        match (added, failed) {
            (Some((device, name)), _) => Ok(self.joined(device, name, grant).await),
            (None, Some(why)) => Err(AccountAnswer::Failed(why)),
            (None, None) => Err(refused("the code matches no request")),
        }
    }

    /// The answer to an approval that added `device`, named `name`: its role on this machine
    /// written, and every grant read again, before the answer when one was asked (B5, B7). A role that could not be written is said, the
    /// device joined all the same, with no role here.
    async fn joined(
        &self,
        device: MachineId,
        name: String,
        grant: Option<Box<RoleGrant>>,
    ) -> AccountAnswer {
        let grant_error = match grant {
            None => None,
            Some(grant) => {
                let home = self.home.clone();
                let id = DeviceId::try_from(device.as_str().to_owned());
                let wrote = tokio::task::spawn_blocking(move || {
                    let id = id.map_err(|error| error.to_string())?;
                    crate::devices::grant_joined(&home, &id, &name, &grant)
                        .map_err(|error| error.to_string())
                })
                .await;
                match wrote {
                    // The grants read again before the answer, so the role holds on every
                    // connection first and nothing read after it is read under the old (B7).
                    Ok(Ok(())) => {
                        self.follow.regrant(&self.mailbox).await;
                        None
                    }
                    Ok(Err(why)) => Some(why),
                    Err(error) => Some(error.to_string()),
                }
            }
        };
        AccountAnswer::Approved(Box::new(TrustApproveResult {
            device: Some(device),
            grant_error,
            meta: None,
        }))
    }

    async fn deny(&mut self, rid: &str) -> Result<AccountAnswer, AccountAnswer> {
        let found = (self.approvers.keys())
            .copied()
            .find(|each| encode_url(each) == rid);
        let Some(found) = found else {
            return Err(refused("no such request"));
        };
        if let Some(approver) = self.approvers.get_mut(&found) {
            let out = approver.deny();
            self.carry_approver(found, out).await;
        }
        Ok(AccountAnswer::Done)
    }

    /// Removes or renames a device of the log (or removes an enrolment key not used).
    async fn change(
        &mut self,
        body: impl FnOnce(KeyId) -> Body,
        device: &MachineId,
    ) -> Result<AccountAnswer, AccountAnswer> {
        let id = KeyId::parse(device.as_str())
            .ok_or_else(|| AccountAnswer::Unusable("not a device id".to_owned()))?;
        let known = self.kept.log.state().is_some_and(|state| {
            state.devices().contains_key(&id) || state.enrolments().contains_key(&id)
        });
        if !known {
            return Err(refused("the account's trust log holds no such device"));
        }
        let signer = std::sync::Arc::clone(&self.device);
        match self.append(body(id), &signer).await {
            Ok(_seq) => Ok(self.trust()),
            Err(why) => Err(refused(&why)),
        }
    }

    /// `trust/join`: with an enrolment key, this machine's entry signed by it; without, a
    /// request a person approves on a device of the log.
    async fn join_asked(&mut self, key: Option<&str>) -> Result<AccountAnswer, AccountAnswer> {
        if self.subject.is_none() {
            return Err(refused(SIGNED_OUT));
        }
        drop(self.sync().await);
        if self.member() {
            return Ok(self.trust());
        }
        let Some(key) = key else {
            self.join().await.map_err(|why| refused(&why))?;
            return Ok(self.trust());
        };
        let key = read_enroll_key(key).ok_or_else(|| {
            AccountAnswer::Unusable("not an enrolment key: it starts lxe_".to_owned())
        })?;
        self.join_with(&key).await
    }

    async fn join_with(&mut self, key: &DeviceKey) -> Result<AccountAnswer, AccountAnswer> {
        let id = KeyId::of(&key.public());
        let state = self.kept.log.state();
        let usable = state
            .and_then(|state| state.enrolments().get(&id))
            .filter(|enrolment| enrolment.consumed_by.is_none());
        let Some(usable) = usable else {
            return Err(refused(
                "the account's trust log holds no such key, or it was used",
            ));
        };
        if usable.key.expires_at.saturating_mul(1000) <= crate::link::files::unix_millis() {
            return Err(refused("the enrolment key ran out: make another"));
        }
        let log = self.kept.log.state().map(localixd_trust::State::log);
        let log = log.ok_or_else(|| refused("the account has no trust log yet"))?;
        let (name, platform) = super::fetch::names().await.map_err(AccountAnswer::Failed)?;
        let record = DeviceRecord::signed(&self.device, &log, self.noise, name, platform);
        if let Some(joining) = self.joining.as_mut() {
            let out = joining.machine.cancel();
            self.carry_newcomer(out).await;
        }
        match self.append(Body::AddDevice(record), key).await {
            Ok(_seq) => Ok(self.trust()),
            Err(why) => Err(refused(&why)),
        }
    }

    async fn enroll_key(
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
        let expires_at = (crate::link::files::unix_millis() / 1000).saturating_add(ttl);
        let entry = Body::EnrollKey(EnrollKey {
            key: key.public(),
            expires_at,
            label,
        });
        let signer = std::sync::Arc::clone(&self.device);
        self.append(entry, &signer)
            .await
            .map_err(|why| refused(&why))?;
        let device = machine_id(&KeyId::of(&key.public()))
            .ok_or_else(|| AccountAnswer::Failed("the key's id".to_owned()))?;
        let expires =
            Timestamp::from_unix_millis(expires_at.saturating_mul(1000)).ok_or_else(|| {
                AccountAnswer::Failed("the key's end is past the year 9999".to_owned())
            })?;
        Ok(AccountAnswer::EnrollKey(Box::new(TrustEnrollKeyResult {
            device,
            key: enroll_key_text(&key).to_string(),
            expires_at: expires,
            meta: None,
        })))
    }

    /// Forgets the log kept here and reads the relay's again: what settles a conflict or a split
    /// once the person knows which log is right.
    async fn reset(&mut self) -> AccountAnswer {
        let home = self.home.clone();
        drop(tokio::task::spawn_blocking(move || super::store::forget(&home)).await);
        self.kept = Kept {
            account: self.subject.clone().unwrap_or_default(),
            ..Kept::default()
        };
        self.joining = None;
        self.approvers.clear();
        self.asked_join = false;
        self.changed().await;
        drop(self.sync().await);
        self.join_on_its_own().await;
        self.trust()
    }
}

/// A device id as the contract carries it.
pub(super) fn machine_id(id: &KeyId) -> Option<MachineId> {
    MachineId::try_from(hex(id.as_bytes())).ok()
}

fn refused(words: &str) -> AccountAnswer {
    AccountAnswer::Refused(words.to_owned())
}
