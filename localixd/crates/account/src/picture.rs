//! The person's picture: the profile names it by an address (OpenID Connect Core 1.0 section 5.1,
//! `picture`), the daemon fetches it once per address and keeps it, and every client is given it
//! as a `data:` URL, so none of them fetches anything itself and each has it offline too.
//!
//! What is taken is held to what a client can draw safely as an image: an `https` address, a body
//! of at most [`MOST_BYTES`] whose first bytes are a PNG's, a JPEG's, a GIF's or a WebP's. An SVG
//! (which may hold a script), an HTML page or anything else is not a picture here.

/// The largest picture kept: a profile's is a small square; this is room for a large one.
pub const MOST_BYTES: usize = 256 * 1024;

/// Why a body is not taken as the picture.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Refused {
    /// The body is empty.
    #[error("the picture is empty")]
    Empty,
    /// The body is over [`MOST_BYTES`].
    #[error("the picture is over {MOST_BYTES} bytes")]
    TooLarge,
    /// The body is none of the kinds taken.
    #[error("the picture is not a PNG, JPEG, GIF or WebP image")]
    Kind,
}

/// The kinds of picture taken, by their first bytes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    Png,
    Jpeg,
    Gif,
    Webp,
}

impl Kind {
    fn of(bytes: &[u8]) -> Option<Self> {
        if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            Some(Self::Png)
        } else if bytes.starts_with(b"\xff\xd8\xff") {
            Some(Self::Jpeg)
        } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
            Some(Self::Gif)
        } else if bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP" {
            Some(Self::Webp)
        } else {
            None
        }
    }

    const fn media(self) -> &'static str {
        match self {
            Self::Png => "image/png",
            Self::Jpeg => "image/jpeg",
            Self::Gif => "image/gif",
            Self::Webp => "image/webp",
        }
    }
}

/// Whether `address` is one the daemon fetches a picture from: `https` alone.
#[must_use]
pub fn fetched_from(address: &str) -> bool {
    address
        .get(..8)
        .is_some_and(|scheme| scheme.eq_ignore_ascii_case("https://"))
        && address.len() > 8
}

/// `bytes` as a `data:` URL, when they are a picture taken.
///
/// # Errors
/// Why they are not: empty, over [`MOST_BYTES`], or none of the kinds taken.
pub fn data_url(bytes: &[u8]) -> Result<String, Refused> {
    if bytes.is_empty() {
        return Err(Refused::Empty);
    }
    if bytes.len() > MOST_BYTES {
        return Err(Refused::TooLarge);
    }
    let kind = Kind::of(bytes).ok_or(Refused::Kind)?;
    let mut url = String::with_capacity(32 + bytes.len().div_ceil(3) * 4);
    url.push_str("data:");
    url.push_str(kind.media());
    url.push_str(";base64,");
    base64(bytes, &mut url);
    Ok(url)
}

const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// `bytes` in base64 with padding (RFC 4648 section 4), onto `out`.
fn base64(bytes: &[u8], out: &mut String) {
    for chunk in bytes.chunks(3) {
        let b = [
            chunk[0],
            chunk.get(1).copied().unwrap_or(0),
            chunk.get(2).copied().unwrap_or(0),
        ];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        let sextets = [n >> 18, n >> 12, n >> 6, n];
        for (at, sextet) in sextets.iter().enumerate() {
            if at <= chunk.len() {
                let index = usize::try_from(sextet & 63).unwrap_or(0);
                out.push(char::from(ALPHABET[index]));
            } else {
                out.push('=');
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{MOST_BYTES, Refused, base64, data_url, fetched_from};

    fn encoded(bytes: &[u8]) -> String {
        let mut out = String::new();
        base64(bytes, &mut out);
        out
    }

    #[test]
    fn base64_is_rfc_4648s() {
        // RFC 4648 section 10's test vectors.
        let vectors = [
            ("", ""),
            ("f", "Zg=="),
            ("fo", "Zm8="),
            ("foo", "Zm9v"),
            ("foob", "Zm9vYg=="),
            ("fooba", "Zm9vYmE="),
            ("foobar", "Zm9vYmFy"),
        ];
        for (plain, coded) in vectors {
            assert_eq!(encoded(plain.as_bytes()), coded, "{plain}");
        }
        assert_eq!(encoded(&[0xff, 0xfe, 0xfd]), "//79");
    }

    #[test]
    fn each_kind_is_named_by_its_first_bytes() {
        let png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR";
        assert!(
            data_url(png).is_ok_and(|url| url.starts_with("data:image/png;base64,iVBORw0KGgo"))
        );
        let jpeg = b"\xff\xd8\xff\xe0\0\x10JFIF";
        assert!(data_url(jpeg).is_ok_and(|url| url.starts_with("data:image/jpeg;base64,")));
        assert!(data_url(b"GIF89a\x01\0").is_ok_and(|url| url.starts_with("data:image/gif;")));
        let webp = b"RIFF\x24\0\0\0WEBPVP8 ";
        assert!(data_url(webp).is_ok_and(|url| url.starts_with("data:image/webp;")));
    }

    #[test]
    fn anything_else_is_refused() {
        assert_eq!(data_url(b""), Err(Refused::Empty));
        assert_eq!(
            data_url(b"<svg xmlns=\"http://www.w3.org/2000/svg\"/>"),
            Err(Refused::Kind)
        );
        assert_eq!(data_url(b"<!doctype html><p>sign in"), Err(Refused::Kind));
        assert_eq!(data_url(b"RIFF\0\0\0\0WAVE"), Err(Refused::Kind));
        let mut large = b"\x89PNG\r\n\x1a\n".to_vec();
        large.resize(MOST_BYTES + 1, 0);
        assert_eq!(data_url(&large), Err(Refused::TooLarge));
        large.truncate(MOST_BYTES);
        assert!(data_url(&large).is_ok());
    }

    #[test]
    fn only_https_is_fetched() {
        assert!(fetched_from("https://avatars.example.com/u/1?v=4"));
        assert!(fetched_from("HTTPS://example.com/a.png"));
        assert!(!fetched_from("https://"));
        assert!(!fetched_from("http://example.com/a.png"));
        assert!(!fetched_from("data:image/png;base64,AAAA"));
        assert!(!fetched_from("file:///etc/passwd"));
        assert!(!fetched_from(""));
    }
}
