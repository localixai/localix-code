//! Unit tests of a device id: 32 lowercase hexadecimal characters, nothing else.

use super::DeviceId;

#[test]
fn a_device_id_is_32_lowercase_hex_characters() {
    assert!(DeviceId::parse("0123456789abcdef0123456789abcdef").is_some());
    for raw in [
        "",
        "0123456789ABCDEF0123456789abcdef",
        "0123456789abcdef0123456789abcde",
        "g123456789abcdef0123456789abcdef",
    ] {
        assert!(DeviceId::parse(raw).is_none(), "{raw:?}");
    }
}
