//! This machine as the registry names one (`localixd_registry::platform`): which of an agent's
//! builds, of Node.js's and of an npm package's fit it; and how it writes a path.

use std::path::Path;

use localixd_contracts::access::PathFlavor;
use localixd_fs::view;
use localixd_os::{Native, PathStyle, Places as _};
use localixd_registry::Platform;
use localixd_registry::platform::{has_musl_loader, platform_of};

/// This machine's platform, as the registry names it.
#[must_use]
pub fn this_platform() -> Option<Platform> {
    let os = std::env::consts::OS;
    let musl = os == "linux" && {
        let names: Vec<String> = view::list(Path::new("/lib"))
            .into_iter()
            .map(|entry| entry.name)
            .collect();
        has_musl_loader(&names)
    };
    platform_of(os, std::env::consts::ARCH, musl)
}

/// How this machine writes a path, as the core and the grants are told it (R6: the system's
/// style is the edge's word, data above it).
#[must_use]
pub fn paths() -> PathFlavor {
    match Native::path_style() {
        PathStyle::Posix => PathFlavor::Posix,
        PathStyle::Windows => PathFlavor::Windows,
    }
}
