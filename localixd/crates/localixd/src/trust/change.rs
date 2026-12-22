//! A device of the account's log removed or renamed from this machine (`docs/trust.md`, "On each
//! machine"). A device goes with every enrolment key nobody used yet: the log does not say who
//! holds a key, so one left behind could let the device add itself again with nobody's yes. The
//! log's own rules know nothing of it, as each entry stands alone there and old logs must read as
//! they did: the keys go in entries of their own, before the device's and once more after it,
//! since until its own entry is taken the device may write another.

use std::sync::Arc;

use localixd_contracts::ext::machines::MachineId;
use localixd_core::{AccountAnswer, Level, Log as Said};
use localixd_trust::{Body, KeyId, Limit, State, Text};

use super::api::refused;
use super::keeper::Keeper;

/// What a removal answers when an unused key stayed in the log.
const KEYS_LEFT: &str = "the device was removed, but an enrolment key not used yet could not be \
                         cancelled, and it may come back with one: localixd devices shows the \
                         keys, and localixd devices remove <key's id> cancels one";
/// What a removal answers when the device added itself again meanwhile.
const BACK: &str = "the device was removed and joined again with an enrolment key: remove it again";

impl Keeper {
    /// `trust/remove`: a device of the log and every enrolment key not used, or one such key.
    pub(super) async fn remove(
        &mut self,
        device: &MachineId,
    ) -> Result<AccountAnswer, AccountAnswer> {
        let id = self.known(device)?;
        let devices = self.kept.log.state().map(State::devices);
        // The last device is never removed, and its keys stay with it.
        let goes = devices.is_some_and(|all| all.contains_key(&id) && all.len() > 1);
        if !goes {
            return self.write(Body::Remove(id)).await;
        }
        self.cancel_keys().await;
        self.write(Body::Remove(id)).await?;
        // What came in between is read first; unread, what is held here is judged.
        drop(self.sync().await);
        self.cancel_keys().await;
        let back = (self.kept.log.state()).is_some_and(|state| state.devices().contains_key(&id));
        if back {
            return Err(refused(BACK));
        }
        if !self.unused().is_empty() {
            return Err(refused(KEYS_LEFT));
        }
        Ok(self.trust())
    }

    /// `trust/rename`: a device of the log.
    pub(super) async fn rename(
        &mut self,
        device: &MachineId,
        name: &str,
    ) -> Result<AccountAnswer, AccountAnswer> {
        let name = Text::new(name, Limit::Name)
            .map_err(|error| AccountAnswer::Unusable(format!("the name: {error}")))?;
        let id = self.known(device)?;
        self.write(Body::Rename(id, name)).await
    }

    /// The id `device` names, of a device or an enrolment key of the log.
    fn known(&self, device: &MachineId) -> Result<KeyId, AccountAnswer> {
        let id = KeyId::parse(device.as_str())
            .ok_or_else(|| AccountAnswer::Unusable("not a device id".to_owned()))?;
        (self.kept.log.state())
            .filter(|state| {
                state.devices().contains_key(&id) || state.enrolments().contains_key(&id)
            })
            .map(|_known| id)
            .ok_or_else(|| refused("the account's trust log holds no such device"))
    }

    /// Appends `body`, signed by this machine: the log after it.
    async fn write(&mut self, body: Body) -> Result<AccountAnswer, AccountAnswer> {
        let signer = Arc::clone(&self.device);
        match self.append(body, &signer).await {
            Ok(_seq) => Ok(self.trust()),
            Err(why) => Err(refused(&why)),
        }
    }

    /// The enrolment keys of the log nobody used yet.
    fn unused(&self) -> Vec<KeyId> {
        (self.kept.log.state().into_iter())
            .flat_map(State::enrolments)
            .filter(|(_, enrolment)| enrolment.consumed_by.is_none())
            .map(|(id, _)| *id)
            .collect()
    }

    /// Takes every unused enrolment key out of the log. One that stays is said in the log and
    /// holds nothing back: the device's removal matters more.
    async fn cancel_keys(&mut self) {
        let signer = Arc::clone(&self.device);
        for id in self.unused() {
            if let Err(why) = self.append(Body::Remove(id), &signer).await {
                let said = Said::new(Level::Warn, "trust.key_kept")
                    .with("key", id.to_string())
                    .with("error", why);
                self.log.write(&said);
            }
        }
    }
}
