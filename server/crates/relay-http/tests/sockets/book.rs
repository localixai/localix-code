//! The tests' side of an account's trust log (docs/RELAY.md, "Trust log"): entries built and
//! signed as a device builds them, appended over `POST /v1/log`, and the plain HTTP calls the
//! log's and the machines' endpoints take.

use super::harness::{Device, Lab, PATH};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use ed25519_dalek::{Signer as _, SigningKey};
use relay_crypto::Ed25519Sha256;
use relay_domain::{Body, DeviceEntry, Entry, KeyId, LogField, LogText, Unsigned};

/// What the tests know of one account's log: its id, who founded it, its last entry and the
/// devices it holds.
pub(crate) struct Book {
    log: [u8; 16],
    founder: SigningKey,
    last: Entry,
    devices: Vec<[u8; 32]>,
}

/// A refusal as the relay answers one (RFC 9457 problem details, `docs/RELAY.md`): its status,
/// and the body with the relay's word in `error`.
pub(crate) fn refusal(status: u16, error: &str) -> (u16, serde_json::Value) {
    let title = axum::http::StatusCode::from_u16(status)
        .ok()
        .and_then(|code| code.canonical_reason())
        .unwrap_or_default();
    let body = serde_json::json!({ "type": "about:blank", "title": title, "status": status, "error": error });
    (status, body)
}

/// A device's entry for `log`: its keys, a name and `linux`, and its proof of possession.
pub(crate) fn device_entry(log: &[u8; 16], key: &SigningKey) -> DeviceEntry {
    let name = LogText::new(LogField::Name, "box").unwrap();
    let platform = LogText::new(LogField::Platform, "linux").unwrap();
    let sign_pub = key.verifying_key().to_bytes();
    let noise_pub = [9u8; 32];
    let message = DeviceEntry::pop_message(log, (&sign_pub, &noise_pub), &name, &platform);
    DeviceEntry {
        sign_pub,
        noise_pub,
        name,
        platform,
        pop: key.sign(&message).to_bytes(),
    }
}

/// The entry of `log` after `prev` (none for the genesis) saying `body`, signed by `key`.
pub(crate) fn entry(log: &[u8; 16], prev: Option<&Entry>, key: &SigningKey, body: Body) -> Entry {
    let unsigned = Unsigned {
        log_id: *log,
        seq: prev.map_or(1, |p| p.unsigned().seq + 1),
        prev: prev.map_or([0; 32], |p| p.hash(&Ed25519Sha256)),
        signer: KeyId::of_key(&Ed25519Sha256, &key.verifying_key().to_bytes()),
        body,
    };
    let signature = key.sign(&unsigned.bytes()).to_bytes();
    unsigned.signed(signature)
}

impl Book {
    /// The next entry, signed by the founder.
    pub(crate) fn next(&self, body: Body) -> Entry {
        entry(&self.log, Some(&self.last), &self.founder, body)
    }

    /// The log's id.
    pub(crate) const fn log(&self) -> &[u8; 16] {
        &self.log
    }

    /// The log's last entry.
    pub(crate) const fn last(&self) -> &Entry {
        &self.last
    }
}

impl Lab {
    /// Makes `device` one of `sub`'s log, founding the log with it when there is none.
    pub(crate) async fn trust(&self, sub: &str, device: &Device) {
        let key = device.key();
        let made = {
            let books = self.books.lock().unwrap();
            match books.get(sub) {
                Some(book) if book.devices.contains(&key.verifying_key().to_bytes()) => return,
                Some(book) => book.next(Body::AddDevice(device_entry(&book.log, key))),
                None => {
                    let log = [sub.bytes().next().unwrap_or(0); 16];
                    entry(&log, None, key, Body::Genesis(device_entry(&log, key)))
                }
            }
        };
        assert_eq!(self.append(sub, &made).await.0, 201);
        self.took(sub, device, made);
    }

    /// Notes `made` as `sub`'s last entry, after `device` founded or joined the log.
    fn took(&self, sub: &str, device: &Device, made: Entry) {
        let key = device.key().verifying_key().to_bytes();
        let mut books = self.books.lock().unwrap();
        let book = books.entry(sub.to_owned()).or_insert_with(|| Book {
            log: made.unsigned().log_id,
            founder: device.key().clone(),
            last: made.clone(),
            devices: Vec::new(),
        });
        book.last = made;
        book.devices.push(key);
    }

    /// The founder's next entry of `sub`'s log, saying `body`, taken over HTTP.
    pub(crate) async fn append_body(&self, sub: &str, body: Body) -> (u16, serde_json::Value) {
        let made = self.book(sub, |book| book.next(body));
        self.take(sub, made).await
    }

    /// `POST /v1/log` of `made`; taken, it is the last entry of `sub`'s book.
    pub(crate) async fn take(&self, sub: &str, made: Entry) -> (u16, serde_json::Value) {
        let answer = self.append(sub, &made).await;
        if answer.0 == 201 {
            self.books.lock().unwrap().get_mut(sub).unwrap().last = made;
        }
        answer
    }

    /// `f` of `sub`'s book.
    pub(crate) fn book<T>(&self, sub: &str, f: impl FnOnce(&Book) -> T) -> T {
        f(self.books.lock().unwrap().get(sub).unwrap())
    }

    /// `POST /v1/log` of `entry` with `sub`'s token.
    pub(crate) async fn append(&self, sub: &str, entry: &Entry) -> (u16, serde_json::Value) {
        self.post(sub, entry.bytes()).await
    }

    /// `POST /v1/log` of the entry `bytes` with `sub`'s token.
    pub(crate) async fn post(&self, sub: &str, bytes: &[u8]) -> (u16, serde_json::Value) {
        let body = format!(r#"{{"entry":"{}"}}"#, URL_SAFE_NO_PAD.encode(bytes));
        self.call("POST", "/v1/log", &self.token(sub), &body).await
    }

    /// `method path` with the bearer `token` and `body`: the status and the parsed answer.
    pub(crate) async fn call(
        &self,
        method: &str,
        path: &str,
        token: &str,
        body: &str,
    ) -> (u16, serde_json::Value) {
        let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", self.port))
            .await
            .unwrap();
        let request = format!(
            "{method} {PATH}{path} HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {token}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        tokio::io::AsyncWriteExt::write_all(&mut stream, request.as_bytes())
            .await
            .unwrap();
        let mut answer = String::new();
        tokio::io::AsyncReadExt::read_to_string(&mut stream, &mut answer)
            .await
            .unwrap();
        let status = answer.split(' ').nth(1).unwrap().parse().unwrap();
        let body = answer.split("\r\n\r\n").nth(1).unwrap_or_default();
        (
            status,
            serde_json::from_str(body).unwrap_or(serde_json::Value::Null),
        )
    }
}
