//! The relay's test kit: [`TestIssuer`] signs RFC 9068 access tokens (and, to be refused, an
//! ID token) with one of two fixed 2048-bit RSA keys, and [`Published`] hands its keys to the
//! relay as the issuer's JWKS would. The keys are tests' alone (`openssl genrsa 2048`, kept as
//! their primes); nothing outside a test trusts them.

mod keys;

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use relay_application::{IssuerKey, IssuerKeys, KeysCall};
use relay_domain::{ClientId, Sub, Timestamp};
use rsa::pkcs1v15::SigningKey;
use rsa::sha2::Sha256;
use rsa::signature::{SignatureEncoding as _, Signer as _};
use rsa::traits::PublicKeyParts as _;
use serde_json::{Value, json};

/// The claims of an access token the relay judges, and the ones it ignores.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AccessClaims {
    /// `iss`.
    pub iss: String,
    /// `aud`, one string.
    pub aud: String,
    /// `scope`.
    pub scope: String,
    /// `sub`: the account.
    pub sub: Sub,
    /// `client_id`.
    pub client_id: ClientId,
    /// `iat`.
    pub iat: Timestamp,
    /// `exp`.
    pub exp: Timestamp,
    /// `jti`.
    pub jti: String,
}

/// An issuer on one of the kit's fixed keys.
pub struct TestIssuer {
    kid: String,
    signing: SigningKey<Sha256>,
    n: String,
    e: String,
}

impl TestIssuer {
    /// The issuer of key `which` (0 or 1; any other is 1): two issuers of different keys are two
    /// issuers, each with a `kid` of its own.
    #[must_use]
    pub fn new(which: usize) -> Self {
        let private = keys::key(which);
        Self {
            kid: format!("test-{which}"),
            n: URL_SAFE_NO_PAD.encode(private.n_bytes()),
            e: URL_SAFE_NO_PAD.encode(private.e_bytes()),
            signing: SigningKey::<Sha256>::new(private),
        }
    }

    /// The published key, as a JWKS lists it.
    #[must_use]
    pub fn keys(&self) -> Vec<IssuerKey> {
        vec![IssuerKey {
            kid: self.kid.clone(),
            n: self.n.clone(),
            e: self.e.clone(),
        }]
    }

    /// The access token of `claims`: RS256, `typ` `at+jwt`, the issuer's `kid`.
    #[must_use]
    pub fn sign_access(&self, claims: &AccessClaims) -> String {
        let body = json!({
            "iss": claims.iss, "aud": claims.aud, "scope": claims.scope,
            "sub": claims.sub.as_str(), "client_id": claims.client_id.as_str(),
            "iat": claims.iat.secs(), "exp": claims.exp.secs(), "jti": claims.jti,
        });
        self.sign("at+jwt", &body)
    }

    /// `claims` signed under a header of `typ`: an ID token is `JWT`, which the relay refuses.
    #[must_use]
    pub fn sign(&self, typ: &str, claims: &Value) -> String {
        let header = json!({ "alg": "RS256", "kid": self.kid, "typ": typ });
        let input = format!("{}.{}", part(&header), part(claims));
        let signature = self.signing.sign(input.as_bytes()).to_vec();
        format!("{input}.{}", URL_SAFE_NO_PAD.encode(signature))
    }
}

fn part(value: &Value) -> String {
    URL_SAFE_NO_PAD.encode(value.to_string())
}

/// An issuer's keys, published at once: the relay's `IssuerKeys` with no fetch.
#[derive(Clone, Debug)]
pub struct Published(pub Vec<IssuerKey>);

impl IssuerKeys for Published {
    fn fetch(&self) -> KeysCall<'_> {
        let keys = self.0.clone();
        Box::pin(async move { Some(keys) })
    }
}
