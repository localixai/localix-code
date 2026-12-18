//! OAuth 2.1 request admission (`Bearer` and optional `DPoP`) with RFC 9728 `WWW-Authenticate`
//! challenges pointing clients at this resource's metadata document.

use std::time::{SystemTime, UNIX_EPOCH};

use axum::http::header::AUTHORIZATION;
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use serde_json::json;

use crate::Shared;
use crate::headers::one;
use crate::reply::{challenge, json_response};
use crate::token::{Access, Expect, Fault, verify_access, verify_dpop};

/// Authenticated caller extracted from a verified access token.
#[derive(Clone, Debug)]
pub(crate) struct Caller {
    pub(crate) account: String,
    pub(crate) token: String,
}

enum Denied {
    Unavailable,
    Invalid { why: &'static str, bound: bool },
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_secs())
}

fn presented(headers: &HeaderMap) -> Option<(&str, bool)> {
    let (scheme, token) = one(headers, AUTHORIZATION.as_str())?.split_once(' ')?;
    let token = token.trim();
    let dpop = scheme.eq_ignore_ascii_case("DPoP");
    ((dpop || scheme.eq_ignore_ascii_case("Bearer")) && !token.is_empty()).then_some((token, dpop))
}

fn bearer_challenge(metadata_url: &str, error: Option<&str>) -> String {
    let prefix = error.map_or(String::new(), |e| format!("error=\"{e}\", "));
    format!("Bearer {prefix}resource_metadata=\"{metadata_url}\", scope=\"openid\"")
}

/// Admits an HTTP request to the MCP endpoint or returns the `401`/`503` error response.
pub(crate) async fn admit(
    shared: &Shared,
    headers: &HeaderMap,
    method: &str,
) -> Result<Caller, Box<Response>> {
    let Some((token, as_dpop)) = presented(headers) else {
        return Err(Box::new(challenge(
            StatusCode::UNAUTHORIZED,
            &bearer_challenge(&shared.config.metadata_url, None),
        )));
    };
    let proof = one(headers, "dpop");
    match verify_request(shared, token, as_dpop, proof, method).await {
        Ok(access) => Ok(Caller {
            account: access.sub,
            token: token.to_owned(),
        }),
        Err(Denied::Unavailable) => Err(Box::new(json_response(
            StatusCode::SERVICE_UNAVAILABLE,
            &json!({ "error": "issuer_unavailable" }),
        ))),
        Err(Denied::Invalid { why, bound }) => {
            shared.log(&format!("auth refused: {why}"));
            let header = if bound {
                format!(
                    "DPoP error=\"invalid_token\", algs=\"EdDSA Ed25519\", \
                     resource_metadata=\"{}\"",
                    shared.config.metadata_url
                )
            } else {
                bearer_challenge(&shared.config.metadata_url, Some("invalid_token"))
            };
            Err(Box::new(challenge(StatusCode::UNAUTHORIZED, &header)))
        }
    }
}

async fn verify_request(
    shared: &Shared,
    token: &str,
    as_dpop: bool,
    proof: Option<&str>,
    method: &str,
) -> Result<Access, Denied> {
    let now = unix_now();
    let expect = Expect {
        issuer: shared.jwks.issuer(),
        audience: &shared.config.resource,
        now,
    };
    let keys = shared.jwks.keys().await.map_err(|error| {
        shared.log(&format!("jwks unavailable: {error}"));
        Denied::Unavailable
    })?;
    let checked = match verify_access(token, &keys, expect) {
        Err(Fault::UnknownKey) => {
            let refreshed = shared.jwks.refreshed().await;
            verify_access(token, &refreshed, expect)
        }
        other => other,
    };
    let access = checked.map_err(|fault| match fault {
        Fault::UnknownKey => Denied::Invalid {
            why: "signed by an unknown issuer key",
            bound: false,
        },
        Fault::Refused(why) => Denied::Invalid { why, bound: false },
    })?;
    let bound = access.jkt.is_some();
    if bound != as_dpop {
        return Err(Denied::Invalid {
            why: "a bound token must use DPoP; an unbound token must use Bearer",
            bound,
        });
    }
    if let Some(jkt) = access.jkt.as_deref() {
        let Some(raw_proof) = proof else {
            return Err(Denied::Invalid {
                why: "a bound token requires one DPoP proof",
                bound: true,
            });
        };
        let proved = verify_dpop(raw_proof, method, &shared.config.resource, token, now)
            .map_err(|why| Denied::Invalid { why, bound: true })?;
        if proved.jkt != jkt {
            return Err(Denied::Invalid {
                why: "DPoP proof key does not match token binding",
                bound: true,
            });
        }
        if !shared.replay.first_time(&proved, now).await {
            return Err(Denied::Invalid {
                why: "DPoP proof was already used",
                bound: true,
            });
        }
    }
    Ok(access)
}
