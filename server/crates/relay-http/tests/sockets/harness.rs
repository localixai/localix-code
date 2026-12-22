//! The test bench: an issuer (the test kit's, on a fixed key, and its published keys), the relay on a loopback port
//! with short times and its trust logs in memory, devices with Ed25519 keys, and a client that
//! dials, proves and reads. A device dialled by `proven` is made one of its account's log first;
//! `pending` dials one as it is.

use super::book::Book;
pub(crate) use super::frames::{closed, next, next_binary, next_frame, next_text, within};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use ed25519_dalek::{Signer as _, SigningKey};
use futures_util::SinkExt as _;
use relay_application::Clock as _;
use relay_application::{Gate, GateConfig, GatePorts, Pages, TrustLog, TrustStore};
use relay_crypto::{AccessTokenReader, Ed25519Sha256, MonotonicTicks, OsEntropy, SystemClock};
use relay_domain::{
    Address, Crypto as _, DeviceId, EnrollRules, Limits, Policy, Rate, Span, Timing, proof_message,
};
use relay_domain::{ClientId, Sub, Timestamp};
use relay_http::{Peer, Relay, RelayPorts, Settings};
use relay_memory::MemoryTrust;
use relay_testkit::{AccessClaims, Published, TestIssuer};
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use tokio::net::{TcpListener, TcpStream};
use tokio_tungstenite::WebSocketStream;
use tokio_tungstenite::tungstenite::client::IntoClientRequest as _;
use tokio_tungstenite::tungstenite::http::{HeaderValue, StatusCode};
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;
use tokio_tungstenite::tungstenite::{Error, Message};

pub(crate) const ISSUER: &str = "https://account.example";
pub(crate) const MIB: usize = 1024 * 1024;
/// The path of the relay's address: every case dials under it, as the relay served beside the
/// account service is (`https://code.localix.ai/relay`).
pub(crate) const PATH: &str = "/relay";
/// The origins of the pages the relay serves.
pub(crate) const PAGE: &str = "https://page.example";
pub(crate) const OTHER_PAGE: &str = "https://other.page.example";

/// The seed of the device of the MCP server the relay is configured with.
pub(crate) const MCP_SERVER: u8 = 90;

/// A client's socket.
pub(crate) type Client = WebSocketStream<TcpStream>;

/// The settings the tests start from: the real limits, short times.
pub(crate) fn settings() -> Settings {
    Settings {
        limits: Limits {
            streams_per_device: 32,
            machines_per_account: 16,
        },
        rate: Rate {
            per_second: 8 * 1024 * 1024,
            burst: 32 * 1024 * 1024,
        },
        // One record of a stream's channels (localixd docs/channels.md), the relay's default.
        max_frame: 64 * 1024,
        liveness: Timing {
            ping: Span::from_millis(500),
            // Far past any wait of a test on a busy runner: a socket the test does not read for a
            // while answers no ping meanwhile. The silence test sets its own (limits.rs).
            silence: Span::from_secs(10),
        },
        hello: Span::from_secs(1),
        pairing: Span::from_secs(1),
        restart_spread: Span::from_millis(200),
        connections: 64,
        enroll: EnrollRules {
            request_ttl: Span::from_secs(300),
            window: Span::from_secs(600),
            block: Span::from_secs(3600),
            requests_most: 3,
            requests_per_device_most: 3,
            refusals_most: 3,
            reveal: Span::from_secs(60),
            outcome: Span::from_secs(600),
        },
    }
}

/// Trust logs in memory.
fn kept() -> Arc<dyn TrustStore> {
    Arc::new(MemoryTrust::default())
}

/// A relay on a loopback port with its issuer.
pub(crate) struct Lab {
    pub(crate) relay: Arc<Relay>,
    pub(crate) port: u16,
    pub(crate) origin: String,
    pub(crate) books: Mutex<BTreeMap<String, Book>>,
    issuer: TestIssuer,
}

impl Lab {
    pub(crate) async fn start() -> Self {
        Self::with(settings(), Span::from_secs(1)).await
    }

    /// A relay whose issuer signs with the kit's other key: its tokens are no other lab's.
    pub(crate) async fn stranger() -> Self {
        Self::of(TestIssuer::new(1), settings(), Span::from_secs(1), kept()).await
    }

    pub(crate) async fn with(settings: Settings, proof: Span) -> Self {
        Self::of(TestIssuer::new(0), settings, proof, kept()).await
    }

    pub(super) async fn of(
        issuer: TestIssuer,
        settings: Settings,
        proof: Span,
        store: Arc<dyn TrustStore>,
    ) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let origin = format!("http://127.0.0.1:{port}{PATH}");
        let keys = issuer.keys();
        let policy = Policy {
            issuer: ISSUER.into(),
            address: Address::parse(&origin).unwrap(),
            clients: vec![ClientId::new("localixd")],
            pages: vec![ClientId::new("code-web")],
            mcp_resources: vec![Address::parse("https://mcp.example/computer").unwrap()],
            mcp_devices: vec![DeviceId::parse(&Device::new(MCP_SERVER).id()).unwrap()],
        };
        let ticks = Arc::new(MonotonicTicks::new());
        let ports = GatePorts {
            clock: Arc::new(SystemClock),
            ticks: Arc::clone(&ticks) as _,
            entropy: Arc::new(OsEntropy),
            crypto: Arc::new(Ed25519Sha256),
            reader: Arc::new(AccessTokenReader),
            issuer: Arc::new(Published(keys)),
        };
        let gate = Gate::new(
            GateConfig {
                policy,
                proof,
                keys_refetch: Span::from_secs(30),
            },
            ports,
        );
        let pages = Pages::new(
            vec![
                ("code-web".into(), PAGE.into()),
                ("code-web".into(), OTHER_PAGE.into()),
            ],
            Arc::clone(&ticks) as _,
            Arc::new(OsEntropy),
            Arc::new(Ed25519Sha256),
        );
        let relay = Relay::new(
            settings,
            RelayPorts {
                gate,
                clock: Arc::new(SystemClock),
                ticks,
                pages,
                entropy: Arc::new(OsEntropy),
                trust: TrustLog::new(store, Arc::new(Ed25519Sha256), Arc::new(SystemClock)),
            },
        );
        assert!(relay.warm().await);
        let router = relay.router();
        tokio::spawn(async move {
            while let Ok((stream, peer)) = listener.accept().await {
                relay_http::connection(stream, router.clone(), Peer(peer.ip()));
            }
        });
        Self {
            relay,
            port,
            origin,
            books: Mutex::default(),
            issuer,
        }
    }

    /// An access token for `sub`, shaped by `edit`.
    pub(crate) fn token_with(&self, sub: &str, edit: impl FnOnce(&mut AccessClaims)) -> String {
        let now = SystemClock.now();
        let mut claims = AccessClaims {
            iss: ISSUER.into(),
            aud: self.origin.clone(),
            scope: "openid".into(),
            sub: Sub::new(sub),
            client_id: ClientId::new("localixd"),
            iat: now,
            exp: Timestamp::from_secs(now.secs() + 600),
            jti: "j".into(),
        };
        edit(&mut claims);
        self.issuer.sign_access(&claims)
    }

    /// A good access token for `sub`.
    pub(crate) fn token(&self, sub: &str) -> String {
        self.token_with(sub, |_| {})
    }

    /// A page access token for `sub` bound to the grant `gid`.
    pub(crate) fn page_token_grant(&self, sub: &str, gid: &str) -> String {
        let now = SystemClock.now().secs();
        self.issuer.sign(
            "at+jwt",
            &serde_json::json!({
                "iss": ISSUER,
                "aud": self.origin,
                "scope": "openid",
                "sub": sub,
                "client_id": "code-web",
                "gid": gid,
                "iat": now,
                "exp": now + 600,
                "jti": gid,
            }),
        )
    }

    /// Dials `path` under the relay's address with the subprotocol `protocol` and the bearer
    /// `token`; the HTTP status when the upgrade is refused.
    pub(crate) async fn dial(
        &self,
        path: &str,
        token: Option<&str>,
        protocol: Option<&str>,
    ) -> Result<Client, StatusCode> {
        self.dial_whole(&format!("{PATH}{path}"), token, protocol)
            .await
    }

    /// Dials `whole`, a path from the root, not under the relay's address.
    pub(crate) async fn dial_whole(
        &self,
        whole: &str,
        token: Option<&str>,
        protocol: Option<&str>,
    ) -> Result<Client, StatusCode> {
        let mut request = format!("ws://127.0.0.1:{}{whole}", self.port)
            .into_client_request()
            .unwrap();
        let h = request.headers_mut();
        if let Some(p) = protocol {
            h.insert("sec-websocket-protocol", HeaderValue::from_str(p).unwrap());
        }
        if let Some(t) = token {
            h.insert(
                "authorization",
                HeaderValue::from_str(&format!("Bearer {t}")).unwrap(),
            );
        }
        let stream = TcpStream::connect(("127.0.0.1", self.port)).await.unwrap();
        let config = WebSocketConfig::default()
            .max_message_size(Some(64 * MIB))
            .max_frame_size(Some(64 * MIB));
        match tokio_tungstenite::client_async_with_config(request, stream, Some(config)).await {
            Ok((ws, _)) => Ok(ws),
            Err(Error::Http(response)) => Err(response.status()),
            Err(other) => panic!("the dial failed: {other}"),
        }
    }

    /// Dials `path` as `device` of `sub`, one of its log, and answers the challenge.
    pub(crate) async fn proven(&self, path: &str, sub: &str, device: &Device) -> Client {
        self.trust(sub, device).await;
        self.pending(path, sub, device).await
    }

    /// Dials `path` as `device` of `sub`, as the log has it, and answers the challenge.
    pub(crate) async fn pending(&self, path: &str, sub: &str, device: &Device) -> Client {
        self.as_token(path, &self.token(sub), device).await
    }

    /// Dials `path` as `device` with `token` and answers the challenge.
    pub(crate) async fn as_token(&self, path: &str, token: &str, device: &Device) -> Client {
        let mut ws = self
            .dial(path, Some(token), Some("localix-relay.v2"))
            .await
            .unwrap();
        let proof = device.prove(&self.origin, &next_text(&mut ws).await, token);
        ws.send(Message::text(proof)).await.unwrap();
        ws
    }

    /// A machine of `sub` on the link, said hello as `name`.
    pub(crate) async fn link(&self, sub: &str, device: &Device, name: &str) -> Client {
        let mut ws = self.proven("/v1/link", sub, device).await;
        ws.send(Message::text(hello(name))).await.unwrap();
        settled(&mut ws).await;
        ws
    }

    /// A spare of `device`, held by the relay.
    pub(crate) async fn spare(&self, sub: &str, device: &Device) -> Client {
        let mut ws = self.proven("/v1/stream/spare", sub, device).await;
        settled(&mut ws).await;
        ws
    }
}

/// A `hello` frame for a machine named `name`.
pub(crate) fn hello(name: &str) -> String {
    let noise = URL_SAFE_NO_PAD.encode([9u8; 32]);
    format!(
        r#"{{"hello":{{"name":"{name}","hostname":"{name}.local","version":"0.9.0","admission":"log","noise":"{noise}"}}}}"#
    )
}

/// Waits until the relay answers a ping on `ws`: everything sent before it was taken.
pub(crate) async fn settled(ws: &mut Client) {
    ws.send(Message::Ping(Vec::new().into())).await.unwrap();
    within("the relay's pong", async {
        loop {
            match next(ws).await {
                Some(Message::Pong(_)) => return,
                Some(Message::Close(frame)) => panic!("closed while settling: {frame:?}"),
                None => panic!("the socket ended while settling"),
                Some(_) => {}
            }
        }
    })
    .await;
}

/// A device and its Ed25519 key.
pub(crate) struct Device(SigningKey);

impl Device {
    pub(crate) fn new(seed: u8) -> Self {
        Self(SigningKey::from_bytes(&[seed; 32]))
    }

    /// The device's signing key.
    pub(crate) const fn key(&self) -> &SigningKey {
        &self.0
    }

    pub(crate) fn id(&self) -> String {
        let digest = Ed25519Sha256.sha256(&self.0.verifying_key().to_bytes());
        DeviceId::of_key_digest(&digest).as_str().to_owned()
    }

    /// The proof frame for a `{"challenge":…}` frame at the relay of `origin` with `token`.
    pub(crate) fn prove(&self, origin: &str, challenge: &str, token: &str) -> String {
        let value: serde_json::Value = serde_json::from_str(challenge).unwrap();
        let bytes = URL_SAFE_NO_PAD
            .decode(value["challenge"].as_str().unwrap())
            .unwrap();
        let challenge = relay_domain::Challenge::new(bytes.try_into().unwrap());
        let digest = Ed25519Sha256.sha256(token.as_bytes());
        let message = proof_message(&Address::parse(origin).unwrap(), &challenge, &digest);
        let key = URL_SAFE_NO_PAD.encode(self.0.verifying_key().to_bytes());
        let sig = URL_SAFE_NO_PAD.encode(self.0.sign(&message).to_bytes());
        format!(r#"{{"proof":{{"key":"{key}","sig":"{sig}"}}}}"#)
    }
}
