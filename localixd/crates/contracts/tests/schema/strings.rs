//! The strings `sample.rs` makes: one for each pattern of the contract, a moment, a plain text
//! within a node's lengths. A pattern with no maker here fails the test.

use serde_json::Value;

use super::sample::Rng;

const LOWER: &[u8] = b"abcdefghijklmnopqrstuvwxyz";
const SAFE: &[u8] = b"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-";
const HEX: &[u8] = b"0123456789abcdef";
/// Bytes a base64 sample is made of: each bit set and clear somewhere.
const BYTES: [u8; 6] = [0, 0xff, 0x0f, 0xf0, 0x55, 0xaa];
/// Base64 as an encoder writes it, padded, the unused bits of a last group zero.
const BASE64: &str =
    "^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/][AQgw]==|[A-Za-z0-9+/]{2}[AEIMQUYcgkosw048]=)?$";

fn text(rng: &mut Rng, alphabet: &[u8], length: u64) -> String {
    (0..length)
        .map(|_| char::from(*rng.pick(alphabet)))
        .collect()
}

/// A canonical whole number of 1 to `digits` digits.
fn digits(rng: &mut Rng, most: u32) -> String {
    rng.between(0, 10_u64.pow(most) - 1).to_string()
}

pub(crate) fn timestamp(rng: &mut Rng) -> String {
    let (year, month) = (rng.between(1970, 2400), rng.between(1, 12));
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let days = match month {
        2 if leap => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    };
    let day = rng.between(1, days);
    let (hour, minute, second) = (rng.between(0, 23), rng.between(0, 59), rng.between(0, 59));
    let fraction = if rng.coin() {
        format!(".{}", digits(rng, 3))
    } else {
        String::new()
    };
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}{fraction}Z")
}

/// A string a pattern of the contract takes. A pattern not here fails: add its maker.
pub(crate) fn patterned(rng: &mut Rng, pattern: &str, node: &Value) -> String {
    let epoch = |rng: &mut Rng| {
        let length = rng.between(8, 32);
        text(rng, SAFE, length)
    };
    match pattern {
        "^[0-9a-f]{32}$" => text(rng, HEX, 32),
        "^[0-9a-f]{64}$" => text(rng, HEX, 64),
        // An enrolment request's id: 16 bytes as base64url, unpadded.
        "^[A-Za-z0-9_-]{22}$" => text(rng, SAFE, 22),
        "^#[0-9a-f]{6}$" => format!("#{}", text(rng, HEX, 6)),
        "^[A-Za-z0-9_-]{8,32}:(0|[1-9][0-9]{0,14})$" => {
            format!("{}:{}", epoch(rng), digits(rng, 15))
        }
        "^[A-Za-z0-9_-]{8,32}\\.(0|[1-9][0-9]{0,9})\\.(0|[1-9][0-9]{0,9})$" => {
            format!("{}.{}.{}", epoch(rng), digits(rng, 10), digits(rng, 10))
        }
        "^[^\\n\\r]*$" => plain(rng, node),
        BASE64 => {
            let length = rng.between(0, 12);
            let bytes: Vec<u8> = (0..length).map(|_| rng.pick(&BYTES).to_owned()).collect();
            localixd_contracts::wire::base64::encode(&bytes)
        }
        "^[a-z0-9][a-z0-9_-]{0,63}$" => id(rng, b"abc0_-"),
        // A worker's name on the board, or one that may be empty (it releases the task).
        "^[A-Za-z0-9._:-]+$" => id(rng, b"abcXY09._:-"),
        "^[A-Za-z0-9._:-]*$" => {
            if rng.coin() {
                String::new()
            } else {
                id(rng, b"abcXY09._:-")
            }
        }
        // A commit's hash, whole or its start.
        "^[0-9a-fA-F]{4,64}$" => {
            let length = rng.between(4, 64);
            text(rng, b"09afAF", length)
        }
        // An app's bundle id: two dotted parts of letters, digits and dashes.
        "^[A-Za-z0-9.-]*\\.[A-Za-z0-9.-]*$" => {
            format!("{}.{}", id(rng, b"abc0-"), id(rng, b"abc0-"))
        }
        // A path under a project's root: one to three parts of letters.
        "^[^/\\\\\\u0000-\\u001f\\u007f-\\u009f]+(/[^/\\\\\\u0000-\\u001f\\u007f-\\u009f]+)*$" => {
            let parts = rng.between(1, 3);
            (0..parts)
                .map(|_| id(rng, b"abcxyz"))
                .collect::<Vec<_>>()
                .join("/")
        }
        // A branch's name: one or two parts of letters, digits and dashes.
        "^[^-/ ~^:?*\\[\\\\\\u0000-\\u001f\\u007f-\\u009f][^ ~^:?*\\[\\\\\\u0000-\\u001f\\u007f-\\u009f]*$" => {
            if rng.coin() {
                format!("{}/{}", id(rng, b"abc0-"), id(rng, b"abc0"))
            } else {
                id(rng, b"abc0")
            }
        }
        // A change's operation id: 1 to 64 of base64url's alphabet.
        "^[A-Za-z0-9_-]+$" => {
            let length = rng.between(1, 64);
            text(rng, SAFE, length)
        }
        "^[a-z][a-z0-9-]*$" | "^[a-z0-9][a-z0-9-]{0,62}$" => id(rng, b"abc0-"),
        // A pref's key: one to three such segments, joined by dots (at most 41 bytes of 64).
        "^[a-z][a-z0-9-]*(\\.[a-z][a-z0-9-]*)*$" => {
            let segments = rng.between(1, 3);
            (0..segments)
                .map(|_| id(rng, b"abc0-"))
                .collect::<Vec<_>>()
                .join(".")
        }
        "^[a-z][a-z0-9_]*$" => id(rng, b"abc0_"),
        "^[A-Z_][A-Z0-9_]*$" => {
            let length = rng.between(0, 12);
            format!(
                "{}{}",
                char::from(*rng.pick(b"AZ_")),
                text(rng, b"AZ09_", length)
            )
        }
        _ if node.get("format").and_then(Value::as_str) == Some("date-time") => timestamp(rng),
        _ if node.get("format").and_then(Value::as_str) == Some("date") => {
            timestamp(rng).chars().take(10).collect()
        }
        _ => panic!("a pattern with no maker in sample.rs: {pattern}"),
    }
}

/// A lowercase letter, then up to 12 of `rest`.
fn id(rng: &mut Rng, rest: &[u8]) -> String {
    let length = rng.between(0, 12);
    format!(
        "{}{}",
        char::from(*rng.pick(LOWER)),
        text(rng, rest, length)
    )
}

/// A string within the node's lengths: lowercase letters, which every refinement of the
/// contract takes (a path inside a root, a branch, a title, a name).
pub(crate) fn plain(rng: &mut Rng, node: &Value) -> String {
    let min = node
        .get("minLength")
        .and_then(Value::as_u64)
        .unwrap_or(0)
        .max(1);
    let max = node
        .get("maxLength")
        .and_then(Value::as_u64)
        .unwrap_or(12)
        .min(min + 12);
    let length = rng.between(min, max);
    text(rng, LOWER, length)
}
