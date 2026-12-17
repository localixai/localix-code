//! The registry's I/O in the shell (V2, against real files and a server on this machine): builds
//! installed and refused, `harness add` and `remove` of builds and npm packages, detection at the
//! start, a client making the same changes over ACP, and one adding an agent by its command.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

// npm's packages here are `/bin/sh` fakes reached through links, as npm installs them on Unix
// (on Windows npm writes `.cmd` files): a Unix case.
#[cfg(unix)]
#[path = "registry/add.rs"]
mod add;
// npm's packages here are `/bin/sh` fakes reached through links, as npm installs them on Unix
// (on Windows npm writes `.cmd` files): a Unix case.
#[cfg(unix)]
#[path = "registry/client.rs"]
mod client;
// npm's packages here are `/bin/sh` fakes reached through links, as npm installs them on Unix
// (on Windows npm writes `.cmd` files): a Unix case.
#[cfg(unix)]
#[path = "registry/defined.rs"]
mod defined;
// An install found through npm's link, a build found by its mode: Unix's shapes of both.
#[path = "registry/detect.rs"]
mod detect;
#[path = "registry/install.rs"]
mod install;
// npm's packages here are `/bin/sh` fakes reached through links, as npm installs them on Unix
// (on Windows npm writes `.cmd` files): a Unix case.
#[cfg(unix)]
#[path = "registry/npm.rs"]
mod npm;
// npm's packages here are `/bin/sh` fakes reached through links, as npm installs them on Unix
// (on Windows npm writes `.cmd` files): a Unix case.
#[cfg(unix)]
#[path = "registry/npm_refused.rs"]
mod npm_refused;
#[path = "registry/refused.rs"]
mod refused;
#[path = "registry/server.rs"]
mod server;
#[path = "registry/tar.rs"]
mod tar;
// npm's packages here are `/bin/sh` fakes reached through links, as npm installs them on Unix
// (on Windows npm writes `.cmd` files): a Unix case.
#[cfg(unix)]
#[path = "registry/warm.rs"]
mod warm;
#[cfg(unix)]
#[path = "registry/warm_added.rs"]
mod warm_added;
