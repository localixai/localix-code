//! Bytes on the wire: base64url without padding, of the exact length the frame gives them.

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;

/// Exactly `N` bytes of base64url without padding.
pub(crate) fn fixed<const N: usize>(text: &str) -> Option<[u8; N]> {
    URL_SAFE_NO_PAD.decode(text).ok()?.try_into().ok()
}
