//! What a request presented to the fake beside its body (the `Authorization` and `DPoP` headers),
//! and the one place a proof is taken: checked by `dpop.rs` against the request, then its key and
//! `jti` recorded until its window ends, so a second proof with the same pair is refused, as the
//! Localix Account server refuses it. A case may make every proof break one rule ([`Break`]).

use super::Issuer;
use super::dpop::{self, Break, PROOF_WINDOW, Target};

/// The headers of a request that the fake reads.
#[derive(Debug, Clone, Copy, Default)]
pub struct Presented<'a> {
    /// `Authorization`, whole (`DPoP <token>`).
    pub authorization: Option<&'a str>,
    /// `DPoP`, the proof.
    pub dpop: Option<&'a str>,
    /// The same request answered again while it is held (a device code's ask, held until the
    /// person answers): its proof was taken when it came and is not a replay now.
    pub again: bool,
}

impl Issuer {
    /// From now on every proof breaks `rule` (`None`: proofs are held to the rules as they are).
    pub fn break_proofs(&mut self, rule: Option<Break>) {
        self.broken = rule;
    }

    /// The thumbprint of the key that proved `proof` for `method path` (with `token` when it goes
    /// with one) at `now`, once: `None` for a proof that breaks a rule or was taken before.
    pub(super) fn proven(
        &mut self,
        (proof, again): (Option<&str>, bool),
        (method, path): (&str, &str),
        token: Option<&str>,
        now: u64,
    ) -> Option<String> {
        let uri = format!("{}{path}", self.url);
        let target = Target {
            method,
            uri: &uri,
            now,
            token,
        };
        let proven = dpop::check(proof, &target, self.broken)?;
        if again {
            return Some(proven.jkt);
        }
        self.seen.retain(|(.., until)| *until >= now);
        let replayed = self.broken == Some(Break::Replay)
            || (self.seen.iter()).any(|(jkt, jti, _)| *jkt == proven.jkt && *jti == proven.jti);
        if replayed {
            return None;
        }
        let until = proven.iat + PROOF_WINDOW;
        self.seen.push((proven.jkt.clone(), proven.jti, until));
        Some(proven.jkt)
    }

    /// Whether `jkt` is the key `bound` names, as the case lets it be.
    pub(super) fn same_key(&self, jkt: &str, bound: &str) -> bool {
        jkt == bound && self.broken != Some(Break::OtherKey)
    }
}
