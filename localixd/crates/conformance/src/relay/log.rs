//! The fake relay's copy of an account's trust log (`docs/trust.md`, "The log"): each entry read
//! and judged as the relay judges it, from the format alone, so that the daemons' own reading of
//! the log is held to an implementation that is not theirs. It knows the devices the log holds,
//! by which it admits streams, and answers `GET /v1/log` pages and `POST /v1/log` refusals in the
//! relay's words.

use localixd_contracts::wire::base64::encode_url;
use read::{Body, Read};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

mod read;

/// The most bytes an entry may be.
const ENTRY_MOST: usize = 1024;
/// The most entries a page carries.
const PAGE_MOST: usize = 256;
/// The log's limits: devices, unused enrolment keys, entries.
const DEVICES_MOST: usize = 64;
const KEYS_MOST: usize = 16;
const ENTRIES_MOST: usize = 4096;

/// Why an entry was not taken: built on another tip (409), or refused with the relay's reason
/// (400).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Refused {
    Stale,
    Bad(&'static str),
}

/// An enrolment key the log holds.
#[derive(Debug, Clone)]
struct Key {
    public: [u8; 32],
    expires_at: u64,
    consumed: bool,
}

/// One account's log: its entries as posted, and the state they make.
#[derive(Debug, Clone, Default)]
pub(super) struct AccountLog {
    log_id: [u8; 16],
    entries: Vec<Vec<u8>>,
    head: [u8; 32],
    /// The devices it holds, by id, with their signing keys.
    devices: BTreeMap<String, [u8; 32]>,
    keys: BTreeMap<String, Key>,
}

impl AccountLog {
    /// The log made of the first `keep` entries of this one: what a relay rolled back shows.
    pub(super) fn first(&self, keep: usize) -> Self {
        let mut log = Self::default();
        for entry in self.entries.iter().take(keep) {
            // Each was taken once, so each is taken again; at the epoch no key has expired.
            let _taken = log.post(entry, 0);
        }
        log
    }

    /// Takes `entry` at `now` (unix seconds), or says why not; nothing changes on a refusal.
    pub(super) fn post(&mut self, entry: &[u8], now: u64) -> Result<(), Refused> {
        let mut next = self.clone();
        next.apply(entry, now)?;
        *self = next;
        Ok(())
    }

    /// Whether the log holds `device`.
    pub(super) fn trusts(&self, device: &str) -> bool {
        self.devices.contains_key(device)
    }

    /// The devices it holds.
    pub(super) fn devices(&self) -> impl Iterator<Item = &String> {
        self.devices.keys()
    }

    /// How many entries it holds.
    pub(super) fn seq(&self) -> usize {
        self.entries.len()
    }

    /// `{"seq","head"}`: the tip, 64 zeros for an empty log.
    pub(super) fn tip(&self) -> Value {
        json!({ "seq": self.entries.len(), "head": hex(&self.head) })
    }

    /// `GET /v1/log?after=<after>`'s body.
    pub(super) fn page(&self, after: usize) -> Value {
        if self.entries.is_empty() {
            return json!({ "seq": 0, "entries": [] });
        }
        let rest = self.entries.get(after..).unwrap_or_default();
        let entries: Vec<String> = rest.iter().take(PAGE_MOST).map(|e| encode_url(e)).collect();
        json!({
            "logId": hex(&self.log_id),
            "seq": self.entries.len(),
            "head": hex(&self.head),
            "entries": entries,
            "more": rest.len() > PAGE_MOST,
        })
    }

    fn apply(&mut self, entry: &[u8], now: u64) -> Result<(), Refused> {
        if entry.len() > ENTRY_MOST {
            return Err(Refused::Bad("too_long"));
        }
        let read = Read::of(entry)?;
        if self.entries.is_empty() {
            if read.kind != 1 {
                return Err(Refused::Bad("no_genesis"));
            }
            if read.seq != 1 || read.prev != [0; 32] {
                return Err(Refused::Bad("not_next"));
            }
            self.log_id = read.log_id;
        } else if read.kind == 1 {
            return Err(Refused::Bad("genesis_exists"));
        } else if read.log_id != self.log_id {
            return Err(Refused::Bad("other_log"));
        }
        let tip = u64::try_from(self.entries.len()).unwrap_or(u64::MAX);
        if read.seq <= tip || (read.seq == tip + 1 && read.prev != self.head) {
            return Err(Refused::Stale);
        }
        if read.seq != tip + 1 {
            return Err(Refused::Bad("not_next"));
        }
        if self.entries.len() >= ENTRIES_MOST {
            return Err(Refused::Bad("log_full"));
        }
        self.body(&read, now)?;
        self.entries.push(entry.to_vec());
        self.head = Sha256::digest(entry).into();
        Ok(())
    }

    /// The entry's body applied, its signature checked by the key the log held before it.
    fn body(&mut self, read: &Read<'_>, now: u64) -> Result<(), Refused> {
        let signer = hex(&read.signer);
        let mut body = Body(read.body);
        match read.kind {
            1 | 2 => {
                let device = body.device(&self.log_id_for(read))?;
                body.end()?;
                let id = key_id(&device);
                if read.kind == 1 {
                    if id != signer {
                        return Err(Refused::Bad("unknown_signer"));
                    }
                    read.verify(&device)?;
                } else {
                    self.signed_add(read, &signer, now)?;
                    if self.devices.contains_key(&id) {
                        return Err(Refused::Bad("id_taken"));
                    }
                    if self.devices.len() >= DEVICES_MOST {
                        return Err(Refused::Bad("too_many_devices"));
                    }
                }
                self.devices.insert(id, device);
            }
            3 => {
                let target = hex(&body.take::<16>()?);
                body.end()?;
                self.signed_by_device(read, &signer)?;
                if self.devices.contains_key(&target) {
                    if self.devices.len() == 1 {
                        return Err(Refused::Bad("last_device"));
                    }
                    self.devices.remove(&target);
                } else if self.keys.get(&target).is_some_and(|key| !key.consumed) {
                    self.keys.remove(&target);
                } else {
                    return Err(Refused::Bad("unknown_target"));
                }
            }
            4 => {
                let target = hex(&body.take::<16>()?);
                body.text()?;
                body.end()?;
                self.signed_by_device(read, &signer)?;
                if !self.devices.contains_key(&target) {
                    return Err(Refused::Bad("unknown_target"));
                }
            }
            5 => {
                let public = body.take::<32>()?;
                let expires_at = u64::from_be_bytes(body.take::<8>()?);
                body.text()?;
                body.end()?;
                self.signed_by_device(read, &signer)?;
                if self.keys.values().filter(|key| !key.consumed).count() >= KEYS_MOST {
                    return Err(Refused::Bad("too_many_keys"));
                }
                let key = Key {
                    public,
                    expires_at,
                    consumed: false,
                };
                self.keys.insert(key_id(&public), key);
            }
            _ => return Err(Refused::Bad("unknown_kind")),
        }
        Ok(())
    }

    /// The log id a device's proof names: the genesis's own for the first entry.
    fn log_id_for(&self, read: &Read<'_>) -> [u8; 16] {
        if self.entries.is_empty() {
            read.log_id
        } else {
            self.log_id
        }
    }

    fn signed_by_device(&self, read: &Read<'_>, signer: &str) -> Result<(), Refused> {
        let key = self
            .devices
            .get(signer)
            .ok_or(Refused::Bad("unknown_signer"))?;
        read.verify(key)
    }

    /// An add's signer: a device the log holds, or an enrolment key, used up by it.
    fn signed_add(&mut self, read: &Read<'_>, signer: &str, now: u64) -> Result<(), Refused> {
        if self.devices.contains_key(signer) {
            return self.signed_by_device(read, signer);
        }
        let key = self
            .keys
            .get_mut(signer)
            .ok_or(Refused::Bad("unknown_signer"))?;
        if key.consumed {
            return Err(Refused::Bad("key_consumed"));
        }
        read.verify(&key.public)?;
        if now >= key.expires_at {
            return Err(Refused::Bad("expired"));
        }
        key.consumed = true;
        Ok(())
    }
}

/// A key's id, as admission derives a device's.
fn key_id(public: &[u8; 32]) -> String {
    super::admit::device(public)
}

/// Lower-case hex.
pub(super) fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write as _;
    bytes.iter().fold(String::new(), |mut out, byte| {
        let _infallible = write!(out, "{byte:02x}");
        out
    })
}

#[cfg(test)]
mod tests;
