//! The relay's operations on an admitted bearer, each with one owner: the HTTP endpoints
//! (`routes.rs`, `computers.rs`, `log.rs`, `ticket.rs`, `renew.rs`) and `code-server`'s
//! in-process bridge call the same function, so the session service reaches the relay with no
//! HTTP hop and every trust, grant and origin check is the endpoint's own.

use crate::computers::listed;
use crate::fate::OtherGrant;
use crate::relay::Relay;
use crate::socket::until;
use crate::trust;
use crate::upgrade::status;
use axum::body::Body;
use axum::http::{Response, StatusCode};
use relay_application::{Admitted, NoTicket, StoreDown};
use relay_domain::{Admission as Admits, Close, DeviceId, Purpose, Span, Sub};
use relay_wire::{log_page_json, machines_json};

/// Why an operation gave no answer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refused {
    /// Refused with this HTTP status (400, 401, 403, 409, 429).
    Status(u16),
    /// The store or the issuer's keys did not answer (503).
    Unavailable,
}

impl Refused {
    /// The HTTP answer of the refusal.
    pub(crate) fn answer(self) -> Response<Body> {
        match self {
            Self::Status(code) => {
                status(StatusCode::from_u16(code).unwrap_or(StatusCode::FORBIDDEN))
            }
            Self::Unavailable => status(StatusCode::SERVICE_UNAVAILABLE),
        }
    }
}

/// The account's computers: their revision and body, the body none when unchanged since `wait`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ComputersList {
    /// The list's revision.
    pub revision: String,
    /// The JSON body, or `None` when it is still the revision waited on (`304`).
    pub body: Option<String>,
}

impl Relay {
    /// Admits a page's bearer token as the HTTP endpoints do; a device's token is refused.
    ///
    /// # Errors
    /// `Status(401)` when refused or not a page's, `Unavailable` when the keys cannot be had.
    pub async fn admit_page_token(&self, token: &str) -> Result<Admitted, Refused> {
        match self.gate.admit_either(token).await {
            Ok((admitted, true)) => Ok(admitted),
            Ok((_device, false)) => Err(Refused::Status(401)),
            Err(relay_domain::Refusal::KeysUnavailable) => Err(Refused::Unavailable),
            Err(_refused) => Err(Refused::Status(401)),
        }
    }

    /// The machines online for `admitted`'s account: those that admit by the account, and the
    /// others the account's trust log holds (`GET /v1/machines`).
    ///
    /// # Errors
    /// `Unavailable` when the trust store does not answer.
    pub async fn machines_of(&self, admitted: &Admitted) -> Result<String, Refused> {
        let mut list = self.presence.machines(&admitted.account);
        // The log is read only when a machine admits by it.
        if list.iter().any(|m| m.hello.admission() == Admits::Log) {
            let state = trust::state(self, &admitted.account)
                .await
                .map_err(|_down| Refused::Unavailable)?;
            list.retain(|m| m.hello.admission() == Admits::Account || state.trusts(&m.device));
        }
        Ok(machines_json(&list))
    }

    /// One page of the account's trust log after `after` (`GET /v1/log`).
    ///
    /// # Errors
    /// `Unavailable` when the trust store does not answer.
    pub async fn log_page(&self, admitted: &Admitted, after: u64) -> Result<String, Refused> {
        let page = self
            .trust
            .page(&admitted.account, after)
            .await
            .map_err(|_down| Refused::Unavailable)?;
        trust::settled(self, &admitted.account).await;
        Ok(log_page_json(&page.state, &page.entries, page.more))
    }

    /// The account's computers (`GET /v1/computers`); with `wait`, held until their revision is
    /// another, or until the bound or the token's end passes, read again on each change of the
    /// account and never on a timer.
    ///
    /// # Errors
    /// `Status(429)` past the account's held requests, `Unavailable` when the store is down.
    pub async fn computers_of(
        &self,
        admitted: &Admitted,
        wait: Option<&str>,
    ) -> Result<ComputersList, Refused> {
        let account = &admitted.account;
        let Some(wait) = wait else {
            let (body, revision) = listed(self, account).await.map_err(down)?;
            let body = Some(body);
            return Ok(ComputersList { revision, body });
        };
        let Some(mut holder) = self.watches.hold(account) else {
            self.metrics.refused("computers_held");
            return Err(Refused::Status(429));
        };
        let left = admitted.exp.saturating_sub(self.clock.now().secs());
        let most = self.wait.millis().min(left.saturating_mul(1000));
        let deadline = self.ticks.now().after(Span::from_millis(most));
        loop {
            let (body, revision) = listed(self, account).await.map_err(down)?;
            if revision != wait {
                let body = Some(body);
                return Ok(ComputersList { revision, body });
            }
            let woken = tokio::select! {
                standing = holder.changed() => standing,
                () = until(self.ticks.as_ref(), deadline) => false,
            };
            if !woken {
                return Ok(ComputersList {
                    revision,
                    body: None,
                });
            }
        }
    }

    /// Takes `device` off `account`'s computers unless its link is held now
    /// (`DELETE /v1/computers/<device>`); one step with a link's row for the account.
    ///
    /// # Errors
    /// `Status(409)` while the link is held, `Unavailable` when the store is down.
    pub async fn forget_computer(&self, account: &Sub, device: &DeviceId) -> Result<(), Refused> {
        let _serial = self.account_locks.hold(account).await;
        if self.presence.admission_of(account, device).is_some() {
            return Err(Refused::Status(409));
        }
        self.computers.forget(account, device).await.map_err(down)?;
        self.watches.changed(account);
        Ok(())
    }

    /// A one-time ticket for a page of `origin` to open `purpose` (`POST /v1/ticket`): its bytes
    /// and the seconds it lives.
    ///
    /// # Errors
    /// `Status(403)` for an origin not served for the page's client or a machine the account
    /// does not reach, `Status(401)` when the bearer has ended, `Unavailable` otherwise.
    pub async fn issue_ticket(
        &self,
        admitted: &Admitted,
        purpose: Purpose,
        origin: &str,
    ) -> Result<([u8; 32], u64), Refused> {
        if !self.pages.serves_for(&admitted.client, origin) {
            return Err(Refused::Status(403));
        }
        if let Purpose::Connect(ref machine) = purpose {
            let reached = trust::reaches(self, &admitted.account, machine, None).await;
            reached.map_err(|why| {
                if why == Close::Unavailable {
                    Refused::Unavailable
                } else {
                    Refused::Status(403)
                }
            })?;
        }
        let now = self.gate.unix_now();
        self.pages
            .issue(admitted, purpose, origin, now)
            .map_err(|e| match e {
                NoTicket::Ended => Refused::Status(401),
                NoTicket::Full => Refused::Unavailable,
            })
    }

    /// Moves the deadline of `device`'s sockets opened under `admitted`'s grant to its `exp`
    /// (`POST /v1/renew`), never shortening one; the `exp`.
    ///
    /// # Errors
    /// `Status(403)` when `device`'s open page sockets are all of another grant.
    pub fn renew(&self, admitted: &Admitted, device: &DeviceId) -> Result<u64, Refused> {
        let grant = admitted
            .grant
            .as_deref()
            .map(|g| self.gate.sha256(g.as_bytes()));
        match self
            .fates
            .renewed(&admitted.account, device, (admitted.exp, grant))
        {
            Ok(_open) => Ok(admitted.exp),
            Err(OtherGrant) => Err(Refused::Status(403)),
        }
    }

    /// Ends at once every open page socket of an ended session of `account`: those opened under
    /// its grant (`grant_digest`), or under none when it named none. A socket still opening under
    /// that grant is closed once its proof is given.
    #[must_use]
    pub fn revoke_session(&self, account: &str, grant_digest: Option<&[u8; 32]>) -> usize {
        if account.is_empty() {
            return 0;
        }
        self.fates
            .revoke(&Sub::new(account), grant_digest, self.ticks.now())
    }
}

/// The store did not answer.
const fn down(StoreDown: StoreDown) -> Refused {
    Refused::Unavailable
}
