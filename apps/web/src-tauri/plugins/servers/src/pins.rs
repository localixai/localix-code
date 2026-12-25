//! What a server is made of, by version: Ubuntu and Node.js, one system made on a computer
//! (`apps/web/scripts/android-system.sh`), and localixd beside it; where each is downloaded from, held
//! to its size and SHA-256; and whether this build carries both instead. Written by the build
//! (`build.rs`) from `apps/web/phone-system/pins.json`.

use std::borrow::Cow;

use localix_code_update::Download;

include!(concat!(env!("OUT_DIR"), "/pins.rs"));
