//! A request whose answer is read whatever its status: the OpenID Connect issuer's form posts (the token, the device
//! authorization and the revocation endpoints, `localixd-account`, with the daemon's DPoP proof
//! where it goes), whose errors come as a 4xx with a JSON body to read, its UserInfo `GET` with the
//! access token and its proof (a 401 for one it no longer takes), the relay's machines list with
//! the relay's token, and this machine's row there (`PUT` and `DELETE /v1/machines/self`). The address held to the same rule as every fetch, no redirect followed, the
//! answer's body cut at its cap.

use ureq::http::{Method, Request};

use crate::HttpError;
use crate::address::Address;
use crate::fetch::{Client, collected};

/// The content type of OAuth 2.0's forms.
const FORM: &str = "application/x-www-form-urlencoded";
/// The content type of the relay's bodies, and what every answer is asked in.
const JSON: &str = "application/json";

impl Client {
    /// `body`, already `application/x-www-form-urlencoded`, posted to `url` (OAuth 2.0's
    /// endpoints, RFC 6749 section 3.2): its status, whatever it is, and its body, at most
    /// `limit` bytes. No redirect is followed (a 3xx is answered as its status), so what is
    /// posted never travels on to another address.
    ///
    /// # Errors
    /// [`HttpError`]: an address that may not be fetched, a body over the cap, a failed
    /// connection or TLS, or the deadline.
    pub async fn post_form(
        &self,
        url: &str,
        body: &[u8],
        limit: u64,
    ) -> Result<(u16, Vec<u8>), HttpError> {
        self.send(Method::POST, url, Vec::new(), Some((FORM, body)), limit)
            .await
    }

    /// `body` posted to `url` as [`Client::post_form`] does, with `proof` as its `DPoP` header
    /// (RFC 9449 section 4.1: the issuer's device authorization and token endpoints). The proof
    /// is never in an error.
    ///
    /// # Errors
    /// What [`Client::post_form`] fails with.
    pub async fn post_form_proven(
        &self,
        url: &str,
        body: &[u8],
        proof: &str,
        limit: u64,
    ) -> Result<(u16, Vec<u8>), HttpError> {
        let headers = vec![("dpop", proof.to_owned())];
        self.send(Method::POST, url, headers, Some((FORM, body)), limit)
            .await
    }

    /// `body`, JSON, posted to `url` with `Authorization: Bearer <token>` (the relay's trust
    /// log): its status, whatever it is, and its body, as [`Client::post_form`] answers. The
    /// token is never in an error.
    ///
    /// # Errors
    /// What [`Client::post_form`] fails with.
    pub async fn post_json_bearer(
        &self,
        url: &str,
        token: &str,
        body: &[u8],
        limit: u64,
    ) -> Result<(u16, Vec<u8>), HttpError> {
        let headers = vec![("authorization", format!("Bearer {token}"))];
        self.send(Method::POST, url, headers, Some((JSON, body)), limit)
            .await
    }

    /// `body`, JSON, put to `url` with `Authorization: Bearer <token>` (the relay's row of this
    /// machine, `PUT /v1/machines/self`), answered as [`Client::post_json_bearer`] is.
    ///
    /// # Errors
    /// What [`Client::post_form`] fails with.
    pub async fn put_json_bearer(
        &self,
        url: &str,
        token: &str,
        body: &[u8],
        limit: u64,
    ) -> Result<(u16, Vec<u8>), HttpError> {
        let headers = vec![("authorization", format!("Bearer {token}"))];
        self.send(Method::PUT, url, headers, Some((JSON, body)), limit)
            .await
    }

    /// `url` deleted with `Authorization: Bearer <token>` (`DELETE /v1/machines/self` at a
    /// sign-out): its status and body, as [`Client::post_form`] answers. The token is never in an
    /// error.
    ///
    /// # Errors
    /// What [`Client::post_form`] fails with.
    pub async fn delete_bearer(
        &self,
        url: &str,
        token: &str,
        limit: u64,
    ) -> Result<(u16, Vec<u8>), HttpError> {
        let headers = vec![("authorization", format!("Bearer {token}"))];
        self.send(Method::DELETE, url, headers, None, limit).await
    }

    /// `url` fetched with `Authorization: Bearer <token>` (RFC 6750 section 2.1; OpenID
    /// Connect's UserInfo endpoint): its status, whatever it is, and its body, at most `limit`
    /// bytes, as [`Client::post_form`] answers. The token is never in an error.
    ///
    /// # Errors
    /// What [`Client::post_form`] fails with.
    pub async fn get_bearer(
        &self,
        url: &str,
        token: &str,
        limit: u64,
    ) -> Result<(u16, Vec<u8>), HttpError> {
        let headers = vec![("authorization", format!("Bearer {token}"))];
        self.send(Method::GET, url, headers, None, limit).await
    }

    /// `url` fetched with `Authorization: DPoP <token>` and `proof` as its `DPoP` header (RFC
    /// 9449 section 7.1; the issuer's UserInfo endpoint for a bound token), answered as
    /// [`Client::get_bearer`] is. Neither the token nor the proof is ever in an error.
    ///
    /// # Errors
    /// What [`Client::post_form`] fails with.
    pub async fn get_proven(
        &self,
        url: &str,
        token: &str,
        proof: &str,
        limit: u64,
    ) -> Result<(u16, Vec<u8>), HttpError> {
        let headers = vec![
            ("authorization", format!("DPoP {token}")),
            ("dpop", proof.to_owned()),
        ];
        self.send(Method::GET, url, headers, None, limit).await
    }

    /// One request with the caller's `headers` and, where it has one, a body of its content type:
    /// the answer's status and its body, at most `limit` bytes.
    async fn send(
        &self,
        method: Method,
        url: &str,
        headers: Vec<(&'static str, String)>,
        body: Option<(&'static str, &[u8])>,
        limit: u64,
    ) -> Result<(u16, Vec<u8>), HttpError> {
        let agent = self.agent().clone();
        let url = url.to_owned();
        let body = body.map(|(kind, bytes)| (kind, bytes.to_vec()));
        tokio::task::spawn_blocking(move || {
            let address = Address::parse(&url)?;
            let mut request = Request::builder().method(method).uri(address.uri().clone());
            if let Some((kind, _)) = &body {
                request = request.header("content-type", *kind);
            }
            request = request.header("accept", JSON);
            for (name, value) in &headers {
                request = request.header(*name, value);
            }
            let answered = match &body {
                Some((_, bytes)) => (request.body(&bytes[..]).map_err(ureq::Error::from))
                    .and_then(|request| agent.run(request)),
                None => (request.body(()).map_err(ureq::Error::from))
                    .and_then(|request| agent.run(request)),
            };
            let response = answered.map_err(|source| HttpError::Transport {
                url: address.shown(),
                source: Box::new(source),
            })?;
            let status = response.status().as_u16();
            Ok((status, collected(response, &address, &url, limit)?))
        })
        .await?
    }
}
