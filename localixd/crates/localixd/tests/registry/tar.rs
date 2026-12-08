//! Archives for the install tests, written byte by byte (the Bun daemon's `test-tar.ts`): a ustar
//! tar of any members, names that climb out and links of every kind included, gzipped here with
//! stored deflate blocks (no `gzip` needed, which Windows lacks); and the
//! SHA-256 a registry would pin for it; and a stored zip of the same members, made on Unix so its
//! modes and links travel with it.

use std::fmt::Write as _;

use sha2::{Digest as _, Sha256};

/// One member of an archive.
#[derive(Clone)]
pub(crate) enum Member {
    Dir(&'static str),
    File(String, &'static str, u32),
    Link(String, String),
    Hard(String, String),
}

fn field(header: &mut [u8], at: usize, len: usize, value: &[u8]) {
    let end = value.len().min(len);
    header[at..at + end].copy_from_slice(&value[..end]);
}

fn octal(header: &mut [u8], at: usize, len: usize, value: u64) {
    let text = format!("{value:0width$o}\0", width = len - 1);
    field(header, at, len, text.as_bytes());
}

fn header(name: &str, kind: u8, size: u64, mode: u32, link: &str) -> [u8; 512] {
    let mut header = [0u8; 512];
    field(&mut header, 0, 100, name.as_bytes());
    octal(&mut header, 100, 8, u64::from(mode));
    octal(&mut header, 108, 8, 0);
    octal(&mut header, 116, 8, 0);
    octal(&mut header, 124, 12, size);
    octal(&mut header, 136, 12, 0);
    header[148..156].copy_from_slice(b"        ");
    header[156] = kind;
    field(&mut header, 157, 100, link.as_bytes());
    field(&mut header, 257, 6, b"ustar\0");
    field(&mut header, 263, 2, b"00");
    let sum: u32 = header.iter().map(|byte| u32::from(*byte)).sum();
    let check = format!("{sum:06o}\0 ");
    header[148..156].copy_from_slice(check.as_bytes());
    header
}

/// A gzipped tar of `members`.
pub(crate) fn tar_gz(members: &[Member]) -> Vec<u8> {
    let mut tar = Vec::new();
    for member in members {
        match member {
            Member::Dir(name) => tar.extend_from_slice(&header(name, b'5', 0, 0o755, "")),
            Member::File(name, content, mode) => {
                tar.extend_from_slice(&header(name, b'0', content.len() as u64, *mode, ""));
                tar.extend_from_slice(content.as_bytes());
                tar.resize(tar.len().div_ceil(512) * 512, 0);
            }
            Member::Link(name, to) => tar.extend_from_slice(&header(name, b'2', 0, 0o777, to)),
            Member::Hard(name, to) => tar.extend_from_slice(&header(name, b'1', 0, 0o644, to)),
        }
    }
    tar.resize(tar.len() + 1024, 0);
    gzip(&tar)
}

/// How a test packs its members, by the address's end.
pub(crate) type Pack = fn(&[Member]) -> Vec<u8>;

/// Every packing a build may come in, with the path it is served at.
pub(crate) const PACKS: [(&str, Pack); 2] = [("/agent.tar.gz", tar_gz), ("/agent.zip", zip)];

/// One member's place in a zip: its name, its Unix mode with the kind's bits, and its bytes (a
/// link's are its target, as Info-ZIP writes one).
fn zip_member(member: &Member) -> (String, u32, Vec<u8>) {
    match member {
        Member::Dir(name) => ((*name).to_owned(), 0o040_755, Vec::new()),
        Member::File(name, content, mode) => {
            (name.clone(), 0o100_000 | mode, content.as_bytes().to_vec())
        }
        Member::Link(name, to) => (name.clone(), 0o120_777, to.clone().into_bytes()),
        Member::Hard(name, _) => panic!("a zip has no hard link: {name}"),
    }
}

/// A zip of `members`, stored (no compression), its files made on Unix so their modes and links
/// travel in the external attributes (APPNOTE 4.4.2, 4.4.15).
pub(crate) fn zip(members: &[Member]) -> Vec<u8> {
    let (mut out, mut central) = (Vec::new(), Vec::new());
    let le16 = |at: &mut Vec<u8>, value: usize| {
        at.extend_from_slice(&u16::try_from(value).unwrap().to_le_bytes());
    };
    let le32 = |at: &mut Vec<u8>, value: u32| at.extend_from_slice(&value.to_le_bytes());
    for member in members {
        let (name, mode, bytes) = zip_member(member);
        let (crc, size) = (crc32(&bytes), u32::try_from(bytes.len()).unwrap());
        let offset = u32::try_from(out.len()).unwrap();
        // Version, flags, method (stored), time, date (1980-01-01), CRC and both sizes.
        let mut common = vec![10, 0, 0, 0, 0, 0, 0, 0, 0x21, 0];
        le32(&mut common, crc);
        le32(&mut common, size);
        le32(&mut common, size);
        le16(&mut common, name.len());
        le16(&mut common, 0);
        le32(&mut out, 0x0403_4b50);
        out.extend_from_slice(&common);
        out.extend_from_slice(name.as_bytes());
        out.extend_from_slice(&bytes);
        le32(&mut central, 0x0201_4b50);
        // Made by Unix (3), version 2.0.
        le16(&mut central, 0x0314);
        central.extend_from_slice(&common);
        // Comment, disk, internal attributes, external (the mode), the local header's place.
        central.extend_from_slice(&[0, 0, 0, 0, 0, 0]);
        le32(&mut central, mode << 16);
        le32(&mut central, offset);
        central.extend_from_slice(name.as_bytes());
    }
    let at = u32::try_from(out.len()).unwrap();
    let size = u32::try_from(central.len()).unwrap();
    out.extend_from_slice(&central);
    le32(&mut out, 0x0605_4b50);
    out.extend_from_slice(&[0, 0, 0, 0]);
    le16(&mut out, members.len());
    le16(&mut out, members.len());
    le32(&mut out, size);
    le32(&mut out, at);
    le16(&mut out, 0);
    out
}

/// `bytes` as a gzip file (RFC 1952) of stored deflate blocks (RFC 1951, 3.2.4): no mtime, no
/// name, so the same bytes give the same file.
fn gzip(bytes: &[u8]) -> Vec<u8> {
    let mut out = vec![0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 0xff];
    let mut blocks = bytes.chunks(0xffff).peekable();
    if blocks.peek().is_none() {
        out.extend_from_slice(&[1, 0, 0, 0xff, 0xff]);
    }
    while let Some(block) = blocks.next() {
        let len = u16::try_from(block.len()).unwrap();
        out.push(u8::from(blocks.peek().is_none()));
        out.extend_from_slice(&len.to_le_bytes());
        out.extend_from_slice(&(!len).to_le_bytes());
        out.extend_from_slice(block);
    }
    out.extend_from_slice(&crc32(bytes).to_le_bytes());
    out.extend_from_slice(&u32::try_from(bytes.len()).unwrap().to_le_bytes());
    out
}

/// The CRC-32 gzip ends with (the reflected polynomial `0xEDB88320`), bit by bit.
fn crc32(bytes: &[u8]) -> u32 {
    let mut crc = !0u32;
    for byte in bytes {
        crc ^= u32::from(*byte);
        for _ in 0..8 {
            crc = (crc >> 1) ^ (0xEDB8_8320 & (crc & 1).wrapping_neg());
        }
    }
    !crc
}

/// The SHA-256 of `bytes` in hexadecimal.
pub(crate) fn sha256(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .fold(String::new(), |mut hex, byte| {
            let _ = write!(hex, "{byte:02x}");
            hex
        })
}
