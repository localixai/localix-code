//! Trusted reverse proxies for guest IP extraction: a header is consulted only when the TCP peer
//! is inside the configured trusted IP/CIDR list. By default that is `X-Forwarded-For`, walked
//! right-to-left to pick the rightmost untrusted client address so spoofed leftmost headers cannot
//! bypass guest limits; or the one header the proxy is configured to name the client in.

use axum::http::{HeaderMap, HeaderName};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

/// A single IP address or CIDR block.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum IpNet {
    V4 { net: u32, mask: u32 },
    V6 { net: u128, mask: u128 },
}

impl IpNet {
    fn parse(raw: &str) -> Result<Self, &'static str> {
        let (addr_str, prefix) = match raw.split_once('/') {
            Some((addr, bits)) => (addr, Some(bits)),
            None => (raw, None),
        };
        let ip: IpAddr = addr_str
            .parse()
            .map_err(|_bad| "trusted_proxies: invalid IP/CIDR")?;
        match ip {
            IpAddr::V4(v4) => Self::v4(v4, prefix),
            IpAddr::V6(v6) => Self::v6(v6, prefix),
        }
    }

    fn v4(ip: Ipv4Addr, prefix: Option<&str>) -> Result<Self, &'static str> {
        let bits = match prefix {
            Some(p) => p
                .parse::<u32>()
                .map_err(|_bad| "trusted_proxies: invalid prefix")?,
            None => 32,
        };
        if bits > 32 {
            return Err("trusted_proxies: IPv4 prefix above 32");
        }
        let mask = if bits == 0 { 0 } else { !0u32 << (32 - bits) };
        Ok(Self::V4 {
            net: u32::from(ip) & mask,
            mask,
        })
    }

    fn v6(ip: Ipv6Addr, prefix: Option<&str>) -> Result<Self, &'static str> {
        let bits = match prefix {
            Some(p) => p
                .parse::<u32>()
                .map_err(|_bad| "trusted_proxies: invalid prefix")?,
            None => 128,
        };
        if bits > 128 {
            return Err("trusted_proxies: IPv6 prefix above 128");
        }
        let mask = if bits == 0 { 0 } else { !0u128 << (128 - bits) };
        Ok(Self::V6 {
            net: u128::from(ip) & mask,
            mask,
        })
    }

    fn contains(self, ip: IpAddr) -> bool {
        let normalized = normalize(ip);
        match (self, normalized) {
            (Self::V4 { net, mask }, IpAddr::V4(v4)) => (u32::from(v4) & mask) == net,
            (Self::V6 { net, mask }, IpAddr::V6(v6)) => (u128::from(v6) & mask) == net,
            (Self::V4 { .. }, IpAddr::V6(_)) | (Self::V6 { .. }, IpAddr::V4(_)) => false,
        }
    }
}

/// Maps IPv4-mapped IPv6 addresses (`::ffff:a.b.c.d`) to their canonical IPv4 form.
const fn normalize(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
            Some(v4) => IpAddr::V4(v4),
            None => IpAddr::V6(v6),
        },
        IpAddr::V4(v4) => IpAddr::V4(v4),
    }
}

/// Configured trusted proxy IPs and CIDRs, and the header they name the client in when it is not
/// `X-Forwarded-For`. Empty by default, which never trusts a header.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TrustedProxies {
    nets: Vec<IpNet>,
    header: Option<HeaderName>,
}

impl TrustedProxies {
    /// Parses a list of IP addresses or CIDR ranges (`"127.0.0.1"`, `"10.0.0.0/8"`, `"::1/128"`).
    ///
    /// # Errors
    /// A static message describing the first invalid entry.
    pub fn parse(entries: &[String]) -> Result<Self, &'static str> {
        let nets = entries
            .iter()
            .map(|e| IpNet::parse(e.trim()))
            .collect::<Result<Vec<_>, _>>()?;
        Ok(Self { nets, header: None })
    }

    /// The same proxies, which name the client alone in the header `name`, one address.
    ///
    /// # Errors
    /// A static message when `name` is not a header's name.
    pub fn naming_client_in(self, name: &str) -> Result<Self, &'static str> {
        let header = name
            .parse()
            .map_err(|_bad| "client_ip_header: not a header's name")?;
        let header = Some(header);
        Ok(Self { header, ..self })
    }

    /// The address of the client whose request came from `tcp_peer` with `headers`: what a trusted
    /// proxy says of it, else the peer's own. A configured header that is absent, repeated or not
    /// one address says nothing.
    #[must_use]
    pub fn client_of(&self, tcp_peer: IpAddr, headers: &HeaderMap) -> IpAddr {
        let Some(name) = &self.header else {
            let xff = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok());
            return self.client_ip(tcp_peer, xff);
        };
        let mut said = headers.get_all(name).iter();
        let only = said.next().filter(|_| said.next().is_none());
        only.filter(|_| self.contains(tcp_peer))
            .and_then(|v| v.to_str().ok()?.trim().parse().ok())
            .unwrap_or(tcp_peer)
    }

    /// Whether `ip` belongs to any configured trusted proxy range.
    #[must_use]
    pub fn contains(&self, ip: IpAddr) -> bool {
        self.nets.iter().any(|net| net.contains(ip))
    }

    /// Resolves the effective client IP for a connection from `tcp_peer` with optional
    /// `X-Forwarded-For` header value.
    #[must_use]
    pub fn client_ip(&self, tcp_peer: IpAddr, xff: Option<&str>) -> IpAddr {
        if !self.contains(tcp_peer) {
            return tcp_peer;
        }
        let Some(xff) = xff else {
            return tcp_peer;
        };
        let mut fallback = tcp_peer;
        for part in xff.rsplit(',') {
            let Ok(ip) = part.trim().parse::<IpAddr>() else {
                return fallback;
            };
            fallback = ip;
            if !self.contains(ip) {
                return ip;
            }
        }
        fallback
    }
}

#[cfg(test)]
#[path = "proxy_tests.rs"]
mod tests;
