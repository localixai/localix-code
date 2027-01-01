//! A word from one program of this Mac to another, posted under a name the two know and heard by whoever follows it, also
//! while another app is in front. Every program of the person's hears it, so it says only that there is
//! something to do or to read, never what.

use objc2_foundation::{NSDistributedNotificationCenter, NSString};

/// Posts `word` under `name`.
pub fn post(name: &str, word: &str) {
    let center = NSDistributedNotificationCenter::defaultCenter();
    // SAFETY: two strings and no other values; delivered at once, though the app that hears it is behind others.
    unsafe {
        center.postNotificationName_object_userInfo_deliverImmediately(
            &NSString::from_str(name),
            Some(&NSString::from_str(word)),
            None,
            true,
        );
    }
}
