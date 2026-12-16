//! How a session ends here (docs/SESSION.md): signing out (its refresh token revoked at the
//! issuer, asked once, then the row gone) and the issuer's back-channel (a logout token whose
//! signature and claims hold and whose `jti` was not seen in the last two minutes ends every
//! session of its `sid`, else of its account); and whether the store answers.

use crate::StoreDown;
use crate::service::SessionService;
use session_domain::{LogoutTarget, Seconds};
use std::sync::PoisonError;

/// How long a logout token's `jti` is remembered.
const SEEN_FOR: Seconds = Seconds::new(120);
/// The most `jti`s remembered at once; past it the oldest go.
const SEEN_MAX: usize = 4096;

impl SessionService {
    /// Ends the session of the cookie `secret`, if there is one: its refresh token revoked at
    /// the issuer, then forgotten here.
    ///
    /// # Errors
    /// `StoreDown` when the store could not answer.
    pub async fn sign_out(&self, secret: Option<&str>) -> Result<(), StoreDown> {
        let Some(secret) = secret else {
            return Ok(());
        };
        let digest = self.ports.digests.digest(secret);
        let Some(session) = self.ports.store.session(digest).await? else {
            return Ok(());
        };
        if let Some(refresh) = self.ports.sealer.open(&session.id, &session.sealed) {
            self.ports.issuer.revoke(&refresh).await;
        }
        self.forget(&session.id).await
    }

    /// Takes the issuer's logout token `token`; whether it was taken (`200`) or not (`400`).
    ///
    /// # Errors
    /// `StoreDown` when the store could not answer.
    pub async fn back_channel(&self, token: &str) -> Result<bool, StoreDown> {
        let Some(claims) = self.ports.issuer.logout_claims(token).await else {
            return Ok(false);
        };
        let s = &self.settings;
        let Ok((target, jti)) = claims.check(&s.issuer, &s.client, self.now()) else {
            return Ok(false);
        };
        if !self.first_sight(jti) {
            return Ok(false);
        }
        let store = &self.ports.store;
        let ended = match &target {
            LogoutTarget::Session(sid) => store.end_sid(&s.issuer, sid).await?,
            LogoutTarget::Account(sub) => store.end_sub(&s.issuer, sub).await?,
        };
        self.drop_held(&ended);
        Ok(true)
    }

    /// Whether `jti` was not seen in the last two minutes; it is remembered from now.
    fn first_sight(&self, jti: String) -> bool {
        let now = self.now();
        let mut seen = self.seen.lock().unwrap_or_else(PoisonError::into_inner);
        seen.retain(|_, until| !until.has_passed(now));
        if seen.contains_key(&jti) {
            return false;
        }
        while seen.len() >= SEEN_MAX {
            let oldest = seen
                .iter()
                .min_by_key(|(_, until)| **until)
                .map(|(j, _)| j.clone());
            let Some(oldest) = oldest else { break };
            seen.remove(&oldest);
        }
        seen.insert(jti, now.after(SEEN_FOR));
        true
    }

    /// Whether the store answers (`GET /auth/ready`).
    pub async fn ready(&self) -> bool {
        self.ports.store.ready().await.is_ok()
    }
}

#[cfg(test)]
#[path = "ending_tests.rs"]
mod tests;
