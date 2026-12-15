//! What `localixd pair` shows a phone: the pairing link (`docs/link.md`, "Pairing a phone") and
//! its QR code drawn in the terminal's text. Pure: every value is given, nothing is read here.

use std::fmt::Write as _;
use std::net::{IpAddr, SocketAddr};

use localixd_config::daemon::{Host, Tcp};
use qrcodegen::{QrCode, QrCodeEcc};

/// Everything a phone needs to pair with this machine and come back: the one-time code, the
/// machine's Noise key (pinned at once, so a swapped machine fails the handshake), where it may
/// be reached directly, the relay it is linked through, and what it is called.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Invitation {
    /// The code's 12 characters, no hyphens.
    pub code: String,
    /// The machine's X25519 public key.
    pub key: [u8; 32],
    /// The network door's addresses, `host:port`, the likeliest first; none without a door.
    pub at: Vec<String>,
    /// The relay's address, while the relay is on.
    pub via: Option<String>,
    /// The machine's name, as a phone shows it ("Connect to <name>?").
    pub name: String,
}

impl Invitation {
    /// `localix://pair?v=1&code=…&key=…[&at=…][&via=…]&name=…`, each value percent-encoded and
    /// the key base64url without padding.
    #[must_use]
    pub(crate) fn link(&self) -> String {
        let mut link = format!(
            "localix://pair?v=1&code={}&key={}",
            encoded(&self.code),
            localixd_contracts::wire::base64::encode_url(&self.key)
        );
        if !self.at.is_empty() {
            let _ = write!(link, "&at={}", encoded(&self.at.join(",")));
        }
        if let Some(via) = &self.via {
            let _ = write!(link, "&via={}", encoded(via));
        }
        let _ = write!(link, "&name={}", encoded(&self.name));
        link
    }
}

/// RFC 3986's percent-encoding: every byte but the unreserved characters.
fn encoded(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            out.push(char::from(byte));
        } else {
            let _ = write!(out, "%{byte:02X}");
        }
    }
    out
}

/// The door's addresses as a phone dials them: the door's own host when it names one, else
/// (`0.0.0.0`, `::`: every interface) the `primary` address the machine reaches its network by.
#[must_use]
pub(crate) fn door_hints(door: Option<Tcp>, primary: Option<IpAddr>) -> Vec<String> {
    let Some(door) = door else {
        return Vec::new();
    };
    match door.host {
        Host::Ip(ip) if ip.is_unspecified() => primary
            .filter(|ip| !ip.is_loopback() && !ip.is_unspecified())
            .map(|ip| SocketAddr::new(ip, door.port).to_string())
            .into_iter()
            .collect(),
        host @ (Host::Ip(_) | Host::Localhost) => vec![String::from(Tcp {
            host,
            port: door.port,
        })],
    }
}

/// The QR code of `text`, drawn two rows of modules a line in block characters with a quiet
/// zone of two modules. Light modules are drawn and dark ones left blank, so the code reads on
/// the light-on-dark terminal it is usually shown on; `None` for a text too long for a QR code.
#[must_use]
pub(crate) fn qr_text(text: &str) -> Option<String> {
    let code = QrCode::encode_text(text, QrCodeEcc::Low).ok()?;
    let size = code.size();
    let quiet = 2;
    let light = |x: i32, y: i32| !code.get_module(x, y);
    let mut out = String::new();
    let mut y = -quiet;
    while y < size + quiet {
        for x in -quiet..size + quiet {
            out.push(match (light(x, y), light(x, y + 1)) {
                (true, true) => '█',
                (true, false) => '▀',
                (false, true) => '▄',
                (false, false) => ' ',
            });
        }
        out.push('\n');
        y += 2;
    }
    Some(out)
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use super::*;

    fn invitation() -> Invitation {
        Invitation {
            code: "7K3M9QPXT2HV".to_owned(),
            key: [1; 32],
            at: vec!["192.168.1.5:7788".to_owned()],
            via: Some("https://code.localix.ai/relay".to_owned()),
            name: "Ana's MacBook".to_owned(),
        }
    }

    #[test]
    fn the_link_carries_every_part_encoded() {
        assert_eq!(
            invitation().link(),
            "localix://pair?v=1&code=7K3M9QPXT2HV&key=AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE\
             &at=192.168.1.5%3A7788&via=https%3A%2F%2Fcode.localix.ai%2Frelay\
             &name=Ana%27s%20MacBook"
        );
    }

    #[test]
    fn a_link_without_door_or_relay_leaves_them_out() {
        let bare = Invitation {
            at: Vec::new(),
            via: None,
            ..invitation()
        };
        let link = bare.link();
        assert!(!link.contains("&at=") && !link.contains("&via="), "{link}");
    }

    #[test]
    fn a_door_on_every_interface_is_hinted_by_the_primary_address() {
        let any = Tcp::try_from("0.0.0.0:7788").unwrap();
        let primary = Some("192.168.1.5".parse().unwrap());
        assert_eq!(door_hints(Some(any), primary), ["192.168.1.5:7788"]);
        let none: [String; 0] = [];
        assert_eq!(door_hints(Some(any), None), none);
        assert_eq!(
            door_hints(Some(any), Some("127.0.0.1".parse().unwrap())),
            none
        );
        let named = Tcp::try_from("100.64.0.7:7788").unwrap();
        assert_eq!(door_hints(Some(named), primary), ["100.64.0.7:7788"]);
        assert_eq!(door_hints(None, primary), none);
    }

    #[test]
    fn the_qr_code_is_square_with_its_quiet_zone() {
        let drawn = qr_text(&invitation().link()).unwrap();
        let lines: Vec<&str> = drawn.lines().collect();
        let width = lines[0].chars().count();
        assert!(lines.iter().all(|line| line.chars().count() == width));
        // Two modules a line: the code's rows plus the quiet zone, halved and rounded up.
        assert_eq!(lines.len(), width.div_ceil(2));
        assert!(
            lines[0].chars().all(|each| each == '█'),
            "the quiet zone is light"
        );
    }
}
