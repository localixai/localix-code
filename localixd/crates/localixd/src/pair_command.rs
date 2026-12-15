//! `localixd pair`: a phone (or any device outside the account) pairs with this machine by one
//! scan. The running `serve` holds a one-time invite as `devices add` makes one; the command
//! shows its code, the pairing link (`docs/link.md`, "Pairing a phone") and that link as a QR
//! code in the terminal. The phone reaches the machine on the network door when one is open and
//! answers, else through the relay by the code's nameplate, and once paired comes back by its own
//! key on whichever answers.

mod invitation;

use std::io::Write as _;
use std::net::{IpAddr, Ipv4Addr, UdpSocket};
use std::path::Path;
use std::process::ExitCode;

pub(crate) use invitation::{Invitation, door_hints, qr_text};

/// The profile a phone is given unless `--profile` says another: all but managing devices and
/// the account (TERM-111: the phone is a person's own, a second device of theirs).
const PHONE_PROFILE: &str = "full";

/// `localixd pair [name] [--profile <profile>]`.
#[derive(Debug, Default)]
pub struct PairCommand {
    /// What to call the device; absent, the name it gives itself.
    pub name: Option<String>,
    /// Its profile; absent, `full`.
    pub profile: Option<String>,
}

fn say(text: &str) {
    drop(writeln!(std::io::stdout(), "{text}"));
}

/// Runs `pair`; its exit code.
pub fn run(command: PairCommand) -> ExitCode {
    let env = <localixd_os::Native as localixd_os::Places>::environment();
    let done = crate::boot::home(&env)
        .map_err(|error| error.to_string())
        .and_then(|home| pair(&home, command));
    match done {
        Ok(()) => ExitCode::SUCCESS,
        Err(said) => {
            drop(writeln!(std::io::stderr(), "{said}"));
            ExitCode::from(1)
        }
    }
}

fn pair(home: &Path, command: PairCommand) -> Result<(), String> {
    let settings = crate::boot::daemon_settings(home).map_err(|error| error.to_string())?;
    let key = crate::identity::read(home)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "no keys yet: start localixd serve, then pair".to_owned())?;
    let profile = command.profile.or_else(|| Some(PHONE_PROFILE.to_owned()));
    let invited = crate::devices_command::invite(home, command.name, profile)?;
    let invitation = Invitation {
        code: invited.code.to_string().replace('-', ""),
        key: *key.public().as_bytes(),
        at: door_hints(settings.listen.door, primary_address()),
        via: settings.relay.relay().map(|relay| relay.to_string()),
        name: machine_name(),
    };
    let link = invitation.link();
    if let Some(drawn) = qr_text(&link) {
        say(&drawn);
    }
    say(&format!(
        "Scan it with the phone, or type the code there: {}",
        invited.code
    ));
    say(&format!("Or open this link on the phone: {link}"));
    say(&format!(
        "Good until {}; it pairs one device, as {}.",
        invited.until, invited.profile
    ));
    Ok(())
}

/// The address this machine reaches its network by: the source address the system would choose
/// for a packet to a documentation address (RFC 5737). Connecting a UDP socket sends nothing.
fn primary_address() -> Option<IpAddr> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    socket.connect((Ipv4Addr::new(192, 0, 2, 1), 9)).ok()?;
    Some(socket.local_addr().ok()?.ip())
}

/// This machine's name, as the relay's hello says it; its host name's words when the system
/// says none in time.
fn machine_name() -> String {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build();
    let facts = runtime
        .ok()
        .and_then(|runtime| runtime.block_on(crate::machine::facts()));
    facts.map_or_else(
        || "this computer".to_owned(),
        |facts| facts.name.to_string(),
    )
}
