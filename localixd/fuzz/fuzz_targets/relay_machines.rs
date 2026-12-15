//! The relay's list of the account's machines, `GET /v1/machines`, as any bytes (V5): `machines`
//! never panics, and a list it takes holds only machines whose device id is 32 lower-case hex
//! characters, each with a 32-byte Noise key and names cut to their bounds, so nothing the relay
//! says is shown past them.
//!
//!   cargo +nightly fuzz run relay_machines fuzz/corpus/relay_machines

#![no_main]

use libfuzzer_sys::fuzz_target;
use localixd_link::frames::machines;

fuzz_target!(|data: &[u8]| {
    let Ok(listed) = machines(data) else {
        return;
    };
    for machine in listed {
        assert_eq!(machine.device.len(), 32);
        assert!(
            machine
                .device
                .bytes()
                .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
        );
        assert!(machine.name.chars().count() <= 256);
        assert!(machine.hostname.chars().count() <= 256);
        assert!(machine.version.chars().count() <= 64);
    }
});
