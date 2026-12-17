//! Unit tests of trusted-proxy IP extraction: untrusted TCP peers never use `X-Forwarded-For`,
//! trusted peers walk right-to-left to pick the rightmost untrusted address, and malformed CIDR
//! entries are rejected.

use super::TrustedProxies;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

fn v4(a: u8, b: u8, c: u8, d: u8) -> IpAddr {
    IpAddr::V4(Ipv4Addr::new(a, b, c, d))
}

#[test]
fn untrusted_peers_ignore_x_forwarded_for() {
    let empty = TrustedProxies::default();
    assert_eq!(
        empty.client_ip(v4(203, 0, 113, 5), Some("198.51.100.1")),
        v4(203, 0, 113, 5)
    );

    let proxies = TrustedProxies::parse(&[String::from("10.0.0.0/8")]).unwrap();
    assert_eq!(
        proxies.client_ip(v4(203, 0, 113, 5), Some("198.51.100.1")),
        v4(203, 0, 113, 5)
    );
}

#[test]
fn trusted_proxies_pick_the_rightmost_untrusted_ip() {
    let proxies = TrustedProxies::parse(&[
        String::from("127.0.0.1"),
        String::from("10.0.0.0/8"),
        String::from("::1"),
    ])
    .unwrap();
    // Spoofed leftmost IP is ignored; real client IP before the proxy chain wins.
    assert_eq!(
        proxies.client_ip(v4(127, 0, 0, 1), Some("1.2.3.4, 198.51.100.9, 10.0.0.5")),
        v4(198, 51, 100, 9)
    );
    // IPv4-mapped IPv6 peer matches IPv4 trusted CIDR.
    let mapped = IpAddr::V6(Ipv4Addr::new(10, 1, 2, 3).to_ipv6_mapped());
    assert_eq!(
        proxies.client_ip(mapped, Some("198.51.100.7")),
        v4(198, 51, 100, 7)
    );
    // IPv6 loopback trusted peer.
    assert_eq!(
        proxies.client_ip(IpAddr::V6(Ipv6Addr::LOCALHOST), Some("2001:db8::1")),
        "2001:db8::1".parse::<IpAddr>().unwrap()
    );
    // Unparseable header falls back safely to the TCP peer.
    assert_eq!(
        proxies.client_ip(v4(127, 0, 0, 1), Some("not-an-ip")),
        v4(127, 0, 0, 1)
    );
}

#[test]
fn invalid_cidrs_are_refused() {
    for bad in ["not-an-ip", "10.0.0.1/33", "::1/129", "10.0.0.1/abc"] {
        assert!(
            TrustedProxies::parse(&[String::from(bad)]).is_err(),
            "{bad}"
        );
    }
}
