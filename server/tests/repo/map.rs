//! The crate map as data (LS-ARCH-1): every crate of the workspace, its layer and the workspace
//! crates it may name, and the lists the other rules read. A crate missing from `CRATES` fails.

/// The layers of the onion, inside out; `Rules` is the crate of these tests.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Layer {
    /// `#![no_std]` + alloc, no I/O: the domain's rules.
    Core,
    /// Use cases and their ports as traits; no runtime, HTTP, SQL or crypto.
    Application,
    /// The wire (the relay's frames, headers and bodies; the session service's pages, issuer and
    /// relay answers) read into types, with no I/O.
    Protocol,
    /// The adapters behind the ports.
    Infrastructure,
    /// The HTTP routes, pages and sockets.
    Interface,
    /// A binary, a composition root.
    Bootstrap,
    /// What the tests share, a dev-dependency only (`relay-testkit`).
    Tests,
    /// The repository's rules (`tests/`).
    Rules,
}

impl Layer {
    /// Whether the layer is held to no I/O, no crypto and a wasm build.
    pub(crate) fn is_pure(self) -> bool {
        match self {
            Self::Core | Self::Application | Self::Protocol => true,
            Self::Infrastructure
            | Self::Interface
            | Self::Bootstrap
            | Self::Tests
            | Self::Rules => false,
        }
    }
}

const INNER: &[&str] = &["relay-domain", "relay-application", "relay-wire"];
/// The relay's Postgres adapter also takes the neutral migration runner.
const RELAY_POSTGRES: &[&str] = &[
    "relay-domain",
    "relay-application",
    "relay-wire",
    "shared-postgres",
];
const CODE_SERVER: &[&str] = &[
    "relay-domain",
    "relay-application",
    "relay-wire",
    "relay-crypto",
    "relay-memory",
    "relay-postgres",
    "relay-issuer",
    "relay-http",
    "session-domain",
    "session-application",
    "session-wire",
    "session-crypto",
    "session-memory",
    "session-postgres",
    "session-upstream",
    "session-http",
];

const RELAY_CRYPTO: &[&str] = &[
    "relay-domain",
    "relay-application",
    "relay-wire",
    "shared-jws",
];

const SESSION_INNER: &[&str] = &["session-domain", "session-application", "session-wire"];
/// The session service's Postgres adapter also takes the neutral migration runner.
const SESSION_POSTGRES: &[&str] = &[
    "session-domain",
    "session-application",
    "session-wire",
    "shared-postgres",
];
const SESSION_UPSTREAM: &[&str] = &[
    "session-domain",
    "session-application",
    "session-wire",
    "shared-jws",
];

/// LS-ARCH-1, LS-ARCH-2: each workspace crate (package name = directory under `crates/`), its
/// layer, and the workspace crates its normal and build dependencies may name.
pub(crate) const CRATES: &[(&str, Layer, &[&str])] = &[
    ("relay-domain", Layer::Core, &[]),
    ("relay-application", Layer::Application, &["relay-domain"]),
    ("relay-wire", Layer::Protocol, &["relay-domain"]),
    ("relay-crypto", Layer::Infrastructure, RELAY_CRYPTO),
    ("relay-memory", Layer::Infrastructure, INNER),
    ("relay-postgres", Layer::Infrastructure, RELAY_POSTGRES),
    ("relay-issuer", Layer::Infrastructure, INNER),
    ("relay-http", Layer::Interface, INNER),
    ("relay-testkit", Layer::Tests, INNER),
    // The load rig (docs/CAPACITY.md): drives the built binary over sockets, naming only the kit.
    ("relay-loadgen", Layer::Tests, &["relay-testkit"]),
    ("session-domain", Layer::Core, &[]),
    (
        "session-application",
        Layer::Application,
        &["session-domain"],
    ),
    ("session-wire", Layer::Protocol, &["session-domain"]),
    ("session-crypto", Layer::Infrastructure, SESSION_INNER),
    ("session-memory", Layer::Infrastructure, SESSION_INNER),
    ("session-postgres", Layer::Infrastructure, SESSION_POSTGRES),
    ("session-upstream", Layer::Infrastructure, SESSION_UPSTREAM),
    ("session-http", Layer::Interface, SESSION_INNER),
    // Unified composition root joining both bounded contexts in-process.
    ("code-server", Layer::Bootstrap, CODE_SERVER),
    // Neutral helpers of no context shared by both contexts' adapters.
    ("shared-postgres", Layer::Infrastructure, &[]),
    ("shared-jws", Layer::Infrastructure, &[]),
    ("server-rules", Layer::Rules, &[]),
];

/// Crates of the map not in the workspace yet: only `arch_members_are_the_crate_map` waits for
/// them; the other rules hold the rest of the map.
pub(crate) const NEW_CRATES: &[&str] = &[];

/// Where a crate of the map lives, relative to the workspace root.
pub(crate) fn dir_of(name: &str, layer: Layer) -> String {
    match layer {
        Layer::Rules => "tests".to_owned(),
        Layer::Core
        | Layer::Application
        | Layer::Protocol
        | Layer::Infrastructure
        | Layer::Interface
        | Layer::Bootstrap
        | Layer::Tests => format!("crates/{name}"),
    }
}

/// The bounded contexts: none names another's crates. The relay, and the session service
/// (docs/SESSION.md). A crate of no context (`shared-postgres`) holds no rule of either and may be
/// named by an adapter of both.
pub(crate) const CONTEXTS: &[&str] = &["relay-", "session-"];

/// Crates a pure crate never reaches, directly or through any dependency: I/O, async runtimes,
/// HTTP, databases, randomness, crypto.
pub(crate) const IO_CRATES: &[&str] = &[
    "tokio",
    "mio",
    "async-std",
    "smol",
    "socket2",
    "axum",
    "axum-core",
    "hyper",
    "hyper-util",
    "tower",
    "tower-http",
    "tower-service",
    "http",
    "http-body",
    "reqwest",
    "ureq",
    "actix-web",
    "warp",
    "sqlx",
    "sqlx-core",
    "sqlx-postgres",
    "postgres",
    "tokio-postgres",
    "rusqlite",
    "diesel",
    "rand",
    "rand_core",
    "rand_chacha",
    "getrandom",
    "jsonwebtoken",
    "ring",
    "rsa",
    "aws-lc-rs",
    "aws-lc-sys",
    "openssl",
    "openssl-sys",
    "rustls",
    "native-tls",
    "sha1",
    "sha2",
    "sha3",
    "hmac",
    "digest",
    "md-5",
    "blake2",
    "blake3",
    "p256",
    "p384",
    "ecdsa",
    "ed25519-dalek",
    "x25519-dalek",
    "curve25519-dalek",
    "argon2",
    "bcrypt",
    "scrypt",
    "pbkdf2",
    "aes",
    "aes-gcm",
    "chacha20poly1305",
    "tempfile",
    "walkdir",
];

/// LS-CORE-1, LS-CORE-3, LS-CORE-6: what the sources of a pure crate never name outside a comment.
pub(crate) const IMPURE_WORDS: &[&str] = &[
    "std::time",
    "SystemTime",
    "Instant",
    "std::env",
    "std::fs",
    "std::net",
    "std::io",
    "std::process",
    "std::thread",
    "HashMap",
    "HashSet",
    "thread_rng",
    "OsRng",
    "getrandom",
    "new_v4",
    "Utc::now",
    "println!",
    "eprintln!",
];

/// The context a crate belongs to, by its name's prefix.
pub(crate) fn context(name: &str) -> Option<&'static str> {
    CONTEXTS.iter().copied().find(|c| name.starts_with(c))
}
