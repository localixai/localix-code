//! Trusted reverse proxies for guest IP extraction: `X-Forwarded-For` is consulted only when the
//! TCP peer is inside the configured trusted IP/CIDR list, walking right-to-left to pick the
//! rightmost untrusted client address so spoofed leftmost headers cannot bypass guest limits.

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

/// Configured trusted proxy IPs and CIDRs. Empty by default, which never trusts `X-Forwarded-For`.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TrustedProxies(Vec<IpNet>);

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
        Ok(Self(nets))
    }

    /// Whether `ip` belongs to any configured trusted proxy range.
    #[must_use]
    pub fn contains(&self, ip: IpAddr) -> bool {
        self.0.iter().any(|net| net.contains(ip))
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
