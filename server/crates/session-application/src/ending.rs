//! How a session ends here (docs/SESSION.md): signing out (its refresh token revoked at the
//! issuer, asked once, then the row gone) and the issuer's back-channel (a logout token whose
//! signature and claims hold and whose `jti` no process saw in the last two minutes ends every
//! session of its `sid`, else of its account); and whether the store answers.

use crate::StoreDown;
use crate::service::SessionService;
use session_domain::{LogoutTarget, Seconds};

/// How long a logout token's `jti` is remembered, by every process (the store's).
const SEEN_FOR: Seconds = Seconds::new(120);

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
        let now = self.now();
        let Ok((target, jti)) = claims.check(&s.issuer, &s.client, now) else {
            return Ok(false);
        };
        let store = &self.ports.store;
        if !store
            .first_sight(&s.issuer, &jti, (now, now.after(SEEN_FOR)))
            .await?
        {
            return Ok(false);
        }
        let ended = match &target {
            LogoutTarget::Session(sid) => store.end_sid(&s.issuer, sid).await?,
            LogoutTarget::Account(sub) => store.end_sub(&s.issuer, sub).await?,
        };
        self.drop_and_notify(&ended);
        Ok(true)
    }

    /// Whether the store answers (`GET /auth/ready`).
    pub async fn ready(&self) -> bool {
        self.ports.store.ready().await.is_ok()
    }
}

#[cfg(test)]
#[path = "ending_tests.rs"]
mod tests;
