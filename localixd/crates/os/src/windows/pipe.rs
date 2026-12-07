//! Named pipes on Windows, the daemon's local endpoints: each made with an access list that lets
//! only its owner in (S4: `security.rs`) and no client from another machine, and each reached only
//! when the process serving it is the same user's, so a pipe another user made first under the
//! name is never spoken to. A pipe busy with another client is tried again a few times, at once
//! and then after short pauses, at the use that needs it (E5: one refusal, not a period).

use std::ffi::OsStr;
use std::io;
use std::os::windows::io::{AsHandle as _, AsRawHandle as _};
use std::path::Path;
use std::time::Duration;

use tokio::net::windows::named_pipe::{
    ClientOptions, NamedPipeClient, NamedPipeServer, ServerOptions,
};
use windows_sys::Win32::Foundation::ERROR_PIPE_BUSY;
use windows_sys::Win32::System::Pipes::GetNamedPipeServerProcessId;
use windows_sys::Win32::System::Threading::OpenProcess;
use windows_sys::Win32::System::Threading::PROCESS_QUERY_LIMITED_INFORMATION;

use super::handle::{check, owned};
use super::security::{Kind, Me, OwnerOnly};

/// The pauses before each try after a busy one.
const BUSY_PAUSES: [Duration; 4] = [
    Duration::from_millis(10),
    Duration::from_millis(40),
    Duration::from_millis(150),
    Duration::from_millis(400),
];

/// Which way bytes go through a pipe, from the server's side.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Way {
    /// Both ways.
    Both,
    /// From the client to the server alone.
    In,
    /// From the server to the client alone.
    Out,
}

/// The name of the pipe that stands for the endpoint at `path`: `\\.\pipe\localixd-` and a hash
/// of the path in any case (FNV-1a, 64 bits), so one folder is one pipe for every client.
#[must_use]
pub fn name_for(path: &Path) -> String {
    let text = path.to_string_lossy().to_lowercase();
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in text.bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!(r"\\.\pipe\localixd-{hash:016x}")
}

/// One instance of the pipe `name` served here, its owner's alone; `first` refuses a name some
/// process serves already.
///
/// # Errors
/// What the system said (the name is served, when `first`).
pub fn serve(name: &str, first: bool, way: Way) -> io::Result<NamedPipeServer> {
    let owner_only = OwnerOnly::new(Kind::File)?;
    let mut options = ServerOptions::new();
    options
        .first_pipe_instance(first)
        .reject_remote_clients(true)
        .access_inbound(way != Way::Out)
        .access_outbound(way != Way::In);
    // SAFETY: the attributes point into `owner_only`, which lives to the end of the call.
    unsafe {
        options.create_with_security_attributes_raw(OsStr::new(name), owner_only.attributes())
    }
}

/// Connects to the pipe `name` when it is served by a process of this user's; a busy pipe is
/// tried again after each pause of [`BUSY_PAUSES`].
///
/// # Errors
/// [`io::ErrorKind::NotFound`] when nothing serves it; [`io::ErrorKind::PermissionDenied`] when
/// another user does; what the system said.
pub async fn dial(name: &str) -> io::Result<NamedPipeClient> {
    let mut pauses = BUSY_PAUSES.iter();
    let client = loop {
        match ClientOptions::new().open(name) {
            Ok(client) => break client,
            Err(error) if error.raw_os_error() == i32::try_from(ERROR_PIPE_BUSY).ok() => {
                let Some(pause) = pauses.next() else {
                    return Err(error);
                };
                tokio::time::sleep(*pause).await;
            }
            Err(error) => return Err(error),
        }
    };
    if !served_by_me(&client)? {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            format!("{name} is served by another user"),
        ));
    }
    Ok(client)
}

/// Whether the process serving `client`'s pipe runs as this process's user.
fn served_by_me(client: &NamedPipeClient) -> io::Result<bool> {
    let mut pid = 0_u32;
    // SAFETY: the client's handle is open for the call.
    check(unsafe { GetNamedPipeServerProcessId(client.as_raw_handle(), &raw mut pid) })?;
    // SAFETY: a handle that may only query the process, owned by `owned`.
    let server = unsafe { owned(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid)) }?;
    Ok(Me::of(server.as_handle())?.same(&Me::now()?))
}

/// Knocks on the pipe `name`: connects and goes, which is all its server waits for. A pipe busy
/// with another knock is knocked on already.
///
/// # Errors
/// [`io::ErrorKind::NotFound`] when nothing serves it; what the system said.
pub fn knock(name: &str) -> io::Result<()> {
    match std::fs::OpenOptions::new().write(true).open(name) {
        Ok(_knocked) => Ok(()),
        Err(error) if error.raw_os_error() == i32::try_from(ERROR_PIPE_BUSY).ok() => Ok(()),
        Err(error) => Err(error),
    }
}
