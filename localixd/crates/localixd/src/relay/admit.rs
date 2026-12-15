//! The admission every socket to the relay passes (`docs/link.md`, "Admission"): the relay's
//! challenge answered with this device's proof, a signature over the relay's address, the challenge
//! and the account's token, so a token taken elsewhere is no use without the key; then, on the
//! link, the machine's hello. The transport carries the frames; what they say is made here.

use std::sync::Arc;

use localixd_contracts::relay::{PROTOCOL, RelayUrl};
use localixd_e2e::device::DeviceKey;
use localixd_link::frames;
use localixd_transport::DialTo;

/// The relay's address and this device's key: what a proof is made of besides the token.
#[derive(Debug, Clone)]
pub(crate) struct Admission {
    origin: Arc<str>,
    device: Arc<DeviceKey>,
}

impl Admission {
    /// The admission at `relay` with `device`.
    pub(crate) fn new(relay: &RelayUrl, device: Arc<DeviceKey>) -> Self {
        Self {
            origin: relay.address().into(),
            device,
        }
    }

    /// The frames that answer the relay's first frame `challenge` under `token`: the proof, then
    /// `then` (the link's hello); `None` when it is not a challenge.
    pub(crate) fn answer(
        &self,
        token: &str,
        challenge: &str,
        then: Option<&str>,
    ) -> Option<Vec<String>> {
        let challenge = frames::challenge(challenge)?;
        let signature = self.device.prove(&self.origin, &challenge, token).ok()?;
        let mut out = Vec::with_capacity(2);
        out.push(frames::proof(&self.device.public(), &signature));
        out.extend(then.map(str::to_owned));
        Some(out)
    }
}

/// A dial of `url` admitted by `admit`, with the token as its bearer and the relay's protocol.
pub(crate) fn dial_to<'a>(
    url: &'a str,
    token: &'a str,
    admit: localixd_transport::Admit<'a>,
    most: usize,
) -> DialTo<'a> {
    DialTo {
        url,
        bearer: token,
        protocol: PROTOCOL,
        admit,
        most,
    }
}

#[cfg(test)]
mod tests {
    use localixd_e2e::device::verify_proof;

    use super::*;

    #[test]
    fn a_challenge_is_answered_with_a_proof_the_relay_verifies_then_the_hello() {
        let relay = RelayUrl::try_from("https://relay.example".to_owned()).unwrap();
        let device = Arc::new(DeviceKey::from_seed(&[1; 32]));
        let admission = Admission::new(&relay, Arc::clone(&device));
        let challenge = format!(
            r#"{{"challenge":"{}"}}"#,
            localixd_contracts::wire::base64::encode_url(&[2; 32])
        );
        let frames = admission
            .answer("the-token", &challenge, Some("{\"hello\":{}}"))
            .unwrap();
        assert_eq!(frames.len(), 2);
        assert_eq!(frames[1], "{\"hello\":{}}");
        let proof: serde_json::Value = serde_json::from_str(&frames[0]).unwrap();
        let signature =
            localixd_contracts::wire::base64::decode_url(proof["proof"]["sig"].as_str().unwrap())
                .unwrap();
        let signature: [u8; 64] = signature.try_into().unwrap();
        let public = device.public();
        let told = ("https://relay.example", &[2; 32], "the-token");
        assert!(verify_proof(&public, told, &signature));
        let elsewhere = ("https://other.example", &[2; 32], "the-token");
        assert!(!verify_proof(&public, elsewhere, &signature));
        assert_eq!(
            admission.answer("the-token", "{\"open\":\"x\"}", None),
            None
        );
    }
}
