//! The ciphersuite both ends must share exactly: OPAQUE's ristretto255-SHA512 with 3DH (RFC 9807,
//! section 7) and argon2id as the key-stretching function. A browser takes `@serenity-kit/opaque`
//! 1.x, the same opaque-ke compiled to WASM, whose default suite and stretch (its `src/lib.rs`,
//! `DefaultCipherSuite` and `KeyStretchingFunctionConfig::MemoryConstrained`) are these: a change
//! to one value here is a login no such browser can finish, so it is a new password file version
//! (`file.rs`) and a new client in the same change.

use argon2::{Algorithm, Argon2, Params, Version};
use opaque_ke::errors::InternalError;
use opaque_ke::generic_array::{ArrayLength, GenericArray};
use opaque_ke::ksf::Ksf;
use opaque_ke::{CipherSuite, Ristretto255, TripleDh};

/// SHA-512, as the OPRF's ristretto255 suite fixes it (RFC 9497, section 4.1); the key exchange
/// hashes with the same.
type Sha512 = <voprf::Ristretto255 as voprf::CipherSuite>::Hash;

/// The one name the daemon's single password is registered under (OPAQUE's credential
/// identifier). It derives the OPRF key from the server setup and never crosses the network: a
/// client sends none, and a daemon has one password, so one name.
pub(crate) const CREDENTIAL: &[u8] = b"owner";

/// argon2id's memory, in KiB: 64 MiB (RFC 9106, section 4, its second recommended option for
/// memory-constrained settings; `@serenity-kit/opaque`'s `memory-constrained`, its default).
pub const ARGON2_MEMORY_KIB: u32 = 1 << 16;
/// argon2id's passes over the memory.
pub const ARGON2_ITERATIONS: u32 = 3;
/// argon2id's lanes.
pub const ARGON2_PARALLELISM: u32 = 4;

/// The parameters above; the fallback is never taken, as the assertion below holds at compile time.
const PARAMS: Params = match Params::new(
    ARGON2_MEMORY_KIB,
    ARGON2_ITERATIONS,
    ARGON2_PARALLELISM,
    None,
) {
    Ok(params) => params,
    Err(_refused) => Params::DEFAULT,
};
const _: () = assert!(
    PARAMS.m_cost() == ARGON2_MEMORY_KIB
        && PARAMS.t_cost() == ARGON2_ITERATIONS
        && PARAMS.p_cost() == ARGON2_PARALLELISM,
    "argon2id refused the login's parameters"
);

/// The key-stretching function: argon2id v1.3 over the OPRF's output with an all-zero 16-byte salt
/// (the OPRF output is already unique to this password and server; opaque-ke and
/// `@serenity-kit/opaque` salt it the same way), as long as the output asked for.
pub struct Stretch(Argon2<'static>);

impl Default for Stretch {
    fn default() -> Self {
        Self(Argon2::new(Algorithm::Argon2id, Version::V0x13, PARAMS))
    }
}

impl Ksf for Stretch {
    fn hash<L: ArrayLength<u8>>(
        &self,
        input: GenericArray<u8, L>,
    ) -> Result<GenericArray<u8, L>, InternalError> {
        let mut output = GenericArray::default();
        self.0
            .hash_password_into(&input, &[0; argon2::RECOMMENDED_SALT_LEN], &mut output)
            .map_err(|_refused| InternalError::KsfError)?;
        Ok(output)
    }
}

/// OPAQUE's suite here: the OPRF and the 3DH key exchange over ristretto255 with SHA-512, and
/// [`Stretch`]. A Rust client of the daemon logs in with opaque-ke over this type.
#[derive(Debug, Clone, Copy)]
pub struct Suite;

impl CipherSuite for Suite {
    type OprfCs = Ristretto255;
    type KeyExchange = TripleDh<Ristretto255, Sha512>;
    type Ksf = Stretch;
}
