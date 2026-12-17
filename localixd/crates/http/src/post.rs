//! A request whose answer is read whatever its status: the OpenID Connect issuer's form posts (the token, the device
//! authorization and the revocation endpoints, `localixd-account`, with the daemon's DPoP proof
//! where it goes), whose errors come as a 4xx with a JSON body to read, its UserInfo `GET` with the
//! access token and its proof (a 401 for one it no longer takes), the relay's machines list with
//! the relay's token, and this machine's row there (`PUT` and `DELETE /v1/machines/self`). The address held to the same rule as every fetch, no redirect followed, the
//! answer's body cut at its cap.

use crate::HttpError;
use crate::address::Address;
use crate::fetch::{Client, read_body};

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
        self.post(
            url,
            "application/x-www-form-urlencoded",
            Vec::new(),
            body,
            limit,
        )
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
        self.post(
            url,
            "application/x-www-form-urlencoded",
            headers,
            body,
            limit,
        )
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
        self.post(url, "application/json", headers, body, limit)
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
        self.send(Verb::Put, url, "application/json", headers, body, limit)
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
        self.send(Verb::Delete, url, "application/json", headers, &[], limit)
            .await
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
        self.get_with(url, headers, limit).await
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
        self.get_with(url, headers, limit).await
    }

    async fn get_with(
        &self,
        url: &str,
        headers: Vec<(&'static str, String)>,
        limit: u64,
    ) -> Result<(u16, Vec<u8>), HttpError> {
        let agent = self.agent().clone();
        let url = url.to_owned();
        tokio::task::spawn_blocking(move || {
            let address = Address::parse(&url)?;
            let mut request = agent
                .get(address.uri().clone())
                .header("accept", "application/json");
            for (name, value) in &headers {
                request = request.header(*name, value);
            }
            let response = request.call().map_err(|source| HttpError::Transport {
                url: url.clone(),
                source: Box::new(source),
            })?;
            answered(response, &address, &url, limit)
        })
        .await?
    }

    async fn post(
        &self,
        url: &str,
        content_type: &'static str,
        headers: Vec<(&'static str, String)>,
        body: &[u8],
        limit: u64,
    ) -> Result<(u16, Vec<u8>), HttpError> {
        self.send(Verb::Post, url, content_type, headers, body, limit)
            .await
    }

    async fn send(
        &self,
        verb: Verb,
        url: &str,
        content_type: &'static str,
        headers: Vec<(&'static str, String)>,
        body: &[u8],
        limit: u64,
    ) -> Result<(u16, Vec<u8>), HttpError> {
        let agent = self.agent().clone();
        let (url, body) = (url.to_owned(), body.to_vec());
        tokio::task::spawn_blocking(move || {
            let address = Address::parse(&url)?;
            let transport = |source| HttpError::Transport {
                url: url.clone(),
                source: Box::new(source),
            };
            let response = match verb {
                Verb::Delete => {
                    let mut request = agent
                        .delete(address.uri().clone())
                        .header("accept", "application/json");
                    for (name, value) in &headers {
                        request = request.header(*name, value);
                    }
                    request.call().map_err(transport)?
                }
                Verb::Post | Verb::Put => {
                    let mut request = match verb {
                        Verb::Put => agent.put(address.uri().clone()),
                        Verb::Post | Verb::Delete => agent.post(address.uri().clone()),
                    }
                    .header("content-type", content_type)
                    .header("accept", "application/json");
                    for (name, value) in &headers {
                        request = request.header(*name, value);
                    }
                    request.send(&body[..]).map_err(transport)?
                }
            };
            answered(response, &address, &url, limit)
        })
        .await?
    }
}

/// The method of a request with a body (or a `DELETE`, which has none).
#[derive(Debug, Clone, Copy)]
enum Verb {
    Post,
    Put,
    Delete,
}

/// `response`'s status and its body, at most `limit` bytes.
fn answered(
    response: ureq::http::Response<ureq::Body>,
    address: &Address,
    url: &str,
    limit: u64,
) -> Result<(u16, Vec<u8>), HttpError> {
    let status = response.status().as_u16();
    let mut bytes = Vec::new();
    read_body(response, address, limit, |chunk| {
        bytes.extend_from_slice(chunk);
        Ok(())
    })
    .map_err(|failure| failure.into_error(url))?;
    Ok((status, bytes))
}
