//! The kit's two RSA keys, each kept as its two primes: test keys made once with `openssl genrsa
//! 2048`, so no test waits for a key to be generated.

use rsa::{BoxedUint, PrivateKey};

const KEYS: [([&str; 4], [&str; 4]); 2] = [
    (
        [
            "d25950a0983b2943a3afd82c8808006f0b50452e3b0e641c58c59e64469d174a",
            "76f43ccbb82cc4b2d789732ec3e44f99a0cde1475d94bda43cf312a376da9cfe",
            "01d2e41765d4a64e90c89fb867988cae316d18ded33c8f34d3ae6bd300e6868d",
            "d7d3c3ee4a74b3eae1cb285c860ba3aa681c979b359cfe29815d0e8ed142f45f",
        ],
        [
            "ceb4700bdb64e50e0e509ec0467eaf40a811bba4f21fc2e40154e99d66f61fc0",
            "9b756e3dd3b5cd286fbbd06d44c59451d66c296eb68104f43780221454618441",
            "b67113be5fe5fd2b08c3f66b766e0e3cf6b810569049a2abbe33a8d863357355",
            "2d4c85e4533fe9f03f7e73c3eafbacc5f94b6e45f987dca59b3ac87eff04e967",
        ],
    ),
    (
        [
            "cdb177c9f60d83653b78e71b568048eba05e4eb887147164654401397a1a3223",
            "6a2b534c1ba2447507a873a2992937a07ef76622e7ee0631b9bf945a384c0b13",
            "f90bfb921e98ce2a15b7a51227ea63f915181fe4a1d8f44f241dd4f551557e8f",
            "64e7621b770fad8b55d9ffae639e668eba8efbe269bf3ea115498d4903cc38ab",
        ],
        [
            "c366a721db5e64e935a54c57d4170ab8f014c89975814526f9b5ed31e836145b",
            "975885fbdb0eadab2de805178fd28af791e599f9e56883731f703fc2413e1128",
            "97852a34c0673b7afd42ed4f3b18e85d5068077e60af62e1c75aea0720b04146",
            "a1f0a05f4c690fbef301e75d7007c434b8ff3bf764f706fcc81ad50f17b5f6b5",
        ],
    ),
];

/// A prime from its hexadecimal parts.
fn prime(parts: &[&str; 4]) -> BoxedUint {
    let hex: String = parts.concat();
    let bytes: Vec<u8> = hex
        .as_bytes()
        .chunks(2)
        .map(|pair| {
            std::str::from_utf8(pair)
                .ok()
                .and_then(|digits| u8::from_str_radix(digits, 16).ok())
                .unwrap_or(0)
        })
        .collect();
    BoxedUint::from_be_slice_vartime(&bytes)
}

/// Key `which` (0 or 1; any other is 1).
#[expect(
    clippy::expect_used,
    reason = "the primes are constants: a key that does not build is the kit's own bug, found by \
              every test at once"
)]
pub(crate) fn key(which: usize) -> PrivateKey {
    let (p, q) = KEYS.get(which).unwrap_or(&KEYS[1]);
    PrivateKey::from_p_q(prime(p), prime(q), BoxedUint::from(65_537_u32))
        .expect("the kit's primes make a key")
}
