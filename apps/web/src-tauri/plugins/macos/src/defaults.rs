//! The app's registered defaults: values the system's frameworks read for this app when the person
//! set none (`NSUserDefaults`' registration domain), kept for the run alone and never written.

use objc2::runtime::AnyObject;
use objc2_foundation::{NSDictionary, NSNumber, NSString, NSUserDefaults};

/// Registers each of `keys` as off for this app's run.
pub fn register_off(keys: &[&str]) {
    let names: Vec<_> = keys.iter().map(|key| NSString::from_str(key)).collect();
    let no = NSNumber::new_bool(false);
    let off: &AnyObject = no.as_ref();
    let name_refs: Vec<&NSString> = names.iter().map(|name| &**name).collect();
    let value_refs: Vec<&AnyObject> = keys.iter().map(|_| off).collect();
    let defaults = NSDictionary::from_slices(&name_refs, &value_refs);
    // SAFETY: every value is an NSNumber, a property-list object, as registered defaults must be.
    unsafe { NSUserDefaults::standardUserDefaults().registerDefaults(&defaults) };
}
