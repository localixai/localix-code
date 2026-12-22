//! The relay over real WebSockets, in the process (docs/RELAY.md): an issuer's real RS256 access
//! tokens, devices with real Ed25519 keys, the relay served on a loopback port as the binary
//! serves it, and clients that speak the wire by hand.

// The modules are test code, so the workspace's test allowances (clippy.toml) reach the harness.
#[cfg(test)]
mod sockets {
    mod admission;
    mod book;
    mod doubt;
    mod enroll;
    mod frames;
    mod guests;
    mod harness;
    mod limits;
    mod log;
    mod mcp;
    mod page;
    mod page_enroll;
    mod pages;
    mod presence;
    mod restart;
    mod store;
    mod streams;
    mod trust;
}
