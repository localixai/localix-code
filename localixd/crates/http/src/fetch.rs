//! A fetch: the redirects followed hop by hop, the status checked, the body read as it arrives
//! and cut at its cap; a build's bytes hashed as they stream into a file of their own.

use std::fs::OpenOptions;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use localixd_os::{Native, PrivateFiles as _, RemoveOnDrop};

use ureq::Body;
use ureq::http::Response;
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};

use crate::HttpError;
use crate::address::{Address, REDIRECTS_MAX, shown};
use crate::digest::Pinned;

/// What a download tells as it goes: the bytes so far and the size the server declared.
pub type Seen = Arc<dyn Fn(u64, Option<u64>) + Send + Sync>;

/// The network, one deadline a request.
#[derive(Debug, Clone)]
pub struct Client {
    agent: ureq::Agent,
    deadline: Duration,
}

impl Client {
    /// A client whose every request, redirects and body included, ends within `deadline`. The
    /// proxies of the environment (`HTTPS_PROXY`, `NO_PROXY`) are taken, as any HTTP client on
    /// the machine takes them. A certificate is trusted as the system trusts it, and only so: the
    /// platform's verifier over ring, no roots of our own (root `Cargo.toml`, P6).
    #[must_use]
    pub fn new(deadline: Duration) -> Self {
        let tls = TlsConfig::builder()
            .provider(TlsProvider::Rustls)
            .root_certs(RootCerts::PlatformVerifier)
            .unversioned_rustls_crypto_provider(Arc::new(rustls::crypto::ring::default_provider()))
            .build();
        let agent = ureq::Agent::config_builder()
            .tls_config(tls)
            .http_status_as_error(false)
            .max_redirects(0)
            .max_redirects_will_error(false)
            .timeout_global(Some(deadline))
            .user_agent(concat!("localixd/", env!("CARGO_PKG_VERSION")))
            .build()
            .new_agent();
        Self { agent, deadline }
    }

    pub(crate) const fn agent(&self) -> &ureq::Agent {
        &self.agent
    }

    /// The body at `url`, at most `limit` bytes.
    ///
    /// # Errors
    /// [`HttpError`]: an address that may not be fetched, a redirect away from https, a status
    /// that is not success, a body over the cap, a failed connection or the deadline.
    pub async fn get(&self, url: &str, limit: u64) -> Result<Vec<u8>, HttpError> {
        let (agent, deadline) = (self.agent.clone(), self.deadline);
        let url = url.to_owned();
        tokio::task::spawn_blocking(move || {
            let (address, response) = open(&agent, &url, deadline)?;
            collected(response, &address, &url, limit)
        })
        .await?
    }

    /// The build at `url` written to the new file `to` (its owner's alone: 0600 on Unix), at most `limit` bytes, its
    /// digest `pinned`. On any failure, a wrong digest included, `to` is removed.
    ///
    /// # Errors
    /// What [`Client::get`] fails with; [`HttpError::Digest`] when the bytes are not the pinned
    /// build; [`HttpError::Write`] when the file cannot be made or written.
    pub async fn download(
        &self,
        url: &str,
        pinned: &Pinned,
        limit: u64,
        to: &Path,
    ) -> Result<u64, HttpError> {
        self.download_seen(url, pinned, limit, to, Arc::new(|_seen, _total| {}))
            .await
    }

    /// [`Client::download`], telling `seen` the bytes so far and the size the server declared
    /// after each chunk, from the thread that reads them: what a person watching is shown. Let go
    /// of before it is whole (its future dropped), it stops at the next chunk and `to` is removed.
    ///
    /// # Errors
    /// What [`Client::download`] fails with.
    pub async fn download_seen(
        &self,
        url: &str,
        pinned: &Pinned,
        limit: u64,
        to: &Path,
        seen: Seen,
    ) -> Result<u64, HttpError> {
        let (agent, deadline) = (self.agent.clone(), self.deadline);
        let (url, pinned, to) = (url.to_owned(), pinned.clone(), to.to_owned());
        // A blocking thread is not stopped by its waiter's end: it looks whether one waits still.
        let waits = Arc::new(());
        let waited = Arc::downgrade(&waits);
        let seen = move |so_far, declared| {
            seen(so_far, declared);
            waited.strong_count() > 0
        };
        let done = tokio::task::spawn_blocking(move || {
            download(&agent, deadline, &url, &pinned, limit, &to, &seen)
        })
        .await?;
        drop(waits);
        done
    }
}

/// Writes the body to `to`, `seen` told each chunk; false of it, nobody waits and it stops.
fn download(
    agent: &ureq::Agent,
    deadline: Duration,
    url: &str,
    pinned: &Pinned,
    limit: u64,
    to: &Path,
    seen: &dyn Fn(u64, Option<u64>) -> bool,
) -> Result<u64, HttpError> {
    let (address, response) = open(agent, url, deadline)?;
    let declared = declared_length(&response);
    let mut so_far = 0u64;
    let failed = |source| HttpError::Write {
        path: to.to_owned(),
        source,
    };
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    let mut file = Native::open_private(&mut options, to).map_err(failed)?;
    let unfinished = RemoveOnDrop::new(to, |path| std::fs::remove_file(path));
    let mut hasher = pinned.hasher();
    let total = read_body(response, &address, limit, |chunk| {
        hasher.update(chunk);
        file.write_all(chunk)?;
        so_far = so_far.saturating_add(chunk.len() as u64);
        if seen(so_far, declared) {
            Ok(())
        } else {
            Err(std::io::Error::other("nobody waits for it"))
        }
    })
    .map_err(|failure| match failure {
        Failure::Sink(source) => failed(source),
        Failure::Http(error) => error,
        Failure::Read(source) => HttpError::Body {
            url: shown(url),
            source,
        },
    })?;
    file.sync_all().map_err(failed)?;
    let actual = hasher.hex();
    if actual != pinned.hex() {
        return Err(HttpError::Digest {
            url: shown(url),
            algorithm: pinned.algorithm(),
            actual,
            expected: pinned.hex(),
        });
    }
    unfinished.keep();
    Ok(total)
}

/// The response at `url`, its redirects followed hop by hop under one total `deadline` (S6).
fn open(
    agent: &ureq::Agent,
    url: &str,
    deadline: Duration,
) -> Result<(Address, Response<Body>), HttpError> {
    let mut address = Address::parse(url)?;
    let stop_at = Instant::now().checked_add(deadline);
    for _hop in 0..=REDIRECTS_MAX {
        let left = match stop_at {
            Some(at) => at
                .checked_duration_since(Instant::now())
                .filter(|left| !left.is_zero())
                .ok_or_else(|| HttpError::Transport {
                    url: address.shown(),
                    source: Box::new(ureq::Error::Timeout(ureq::Timeout::Global)),
                })?,
            None => deadline,
        };
        let response = agent
            .get(address.uri().clone())
            .config()
            .timeout_global(Some(left))
            .build()
            .call()
            .map_err(|source| HttpError::Transport {
                url: address.shown(),
                source: Box::new(source),
            })?;
        let status = response.status();
        if status.is_success() {
            return Ok((address, response));
        }
        let location = response
            .headers()
            .get("location")
            .and_then(|value| value.to_str().ok());
        match location {
            Some(location) if status.is_redirection() => address = address.redirect(location)?,
            Some(_) | None => {
                return Err(HttpError::Status {
                    url: shown(url),
                    status: status.as_u16(),
                });
            }
        }
    }
    Err(HttpError::Redirects(shown(url)))
}

/// Why reading a body stopped.
enum Failure {
    Http(HttpError),
    Read(std::io::Error),
    Sink(std::io::Error),
}

impl Failure {
    fn into_error(self, url: &str) -> HttpError {
        match self {
            Self::Http(error) => error,
            Self::Read(source) | Self::Sink(source) => HttpError::Body {
                url: shown(url),
                source,
            },
        }
    }
}

/// The size the server declared for the body, if it did.
fn declared_length(response: &Response<Body>) -> Option<u64> {
    response
        .headers()
        .get("content-length")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok())
}

/// The body whole, at most `limit` bytes; a body that breaks off is said of `url`, the address
/// that was asked for.
pub(crate) fn collected(
    response: Response<Body>,
    address: &Address,
    url: &str,
    limit: u64,
) -> Result<Vec<u8>, HttpError> {
    let mut bytes = Vec::new();
    read_body(response, address, limit, |chunk| {
        bytes.extend_from_slice(chunk);
        Ok(())
    })
    .map_err(|failure| failure.into_error(url))?;
    Ok(bytes)
}

/// The body handed to `sink` chunk by chunk, cut off past `limit` (declared or as it comes).
fn read_body(
    response: Response<Body>,
    address: &Address,
    limit: u64,
    mut sink: impl FnMut(&[u8]) -> std::io::Result<()>,
) -> Result<u64, Failure> {
    let too_large = || {
        Failure::Http(HttpError::TooLarge {
            url: address.shown(),
            limit,
        })
    };
    let declared = declared_length(&response);
    if declared.is_some_and(|declared| declared > limit) {
        return Err(too_large());
    }
    let mut reader = response
        .into_body()
        .into_with_config()
        .limit(u64::MAX)
        .reader();
    let mut buffer = vec![0u8; 64 * 1024];
    let mut total = 0u64;
    loop {
        let read = reader.read(&mut buffer).map_err(Failure::Read)?;
        if read == 0 {
            return Ok(total);
        }
        total = total.saturating_add(read as u64);
        if total > limit {
            return Err(too_large());
        }
        sink(buffer.get(..read).unwrap_or_default()).map_err(Failure::Sink)?;
    }
}
