//! `localixd acp --machine <device>`: ACP on stdin and stdout with another machine of the
//! person's account, one the account's trust log holds (`localixd devices`). The running `serve`
//! holds the account's token and this machine's keys, so the command reaches it as `acp` does
//! (started in the background when none runs) at `?machine=<device>`, and `serve` carries the
//! connection to that machine end to end encrypted ([`crate::relay`]). There is no embedded
//! fallback: another machine is reached only through `serve`.

use std::collections::BTreeMap;
use std::io::Write as _;
use std::process::ExitCode;

use localixd_contracts::ext::machines::MachineId;
use localixd_os::{Native, Places as _};
use localixd_transport::CLIENT_MESSAGE_BYTES;

use crate::log::Logger;

/// Runs the command; its exit code (2 for a device that is not one, 1 for no `serve`).
pub fn run(device: &str) -> ExitCode {
    let Ok(device) = MachineId::try_from(device.to_owned()) else {
        let said = format!(
            "localixd: {device} is not a device id: 32 lower-case hex characters, as localixd \
             machines lists them"
        );
        drop(writeln!(std::io::stderr(), "{said}"));
        return ExitCode::from(2);
    };
    let env: BTreeMap<String, String> = Native::environment();
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()
        .map_err(|error| error.to_string());
    let outcome = runtime.and_then(|runtime| {
        let outcome = runtime.block_on(carried(&device, &env));
        // A task still reading a closed stdin is not waited for.
        runtime.shutdown_background();
        outcome
    });
    match outcome {
        Ok(()) => ExitCode::SUCCESS,
        Err(said) => {
            drop(writeln!(std::io::stderr(), "localixd: {said}"));
            ExitCode::from(1)
        }
    }
}

/// Stdio carried to the `serve` of this folder, at `?machine=<device>`.
async fn carried(device: &MachineId, env: &BTreeMap<String, String>) -> Result<(), String> {
    let home = crate::boot::home(env).map_err(|error| error.to_string())?;
    let socket = home.join("daemon.sock");
    let log = Logger::from_settings(env);
    let url = format!("{}?machine={device}", crate::autostart::LOCAL_URL);
    let Some(daemon) = crate::autostart::reach(&home, &socket, &url, env, log).await else {
        return Err("no localixd serve could be reached or started".to_owned());
    };
    let stdio = localixd_transport::stdio(CLIENT_MESSAGE_BYTES);
    // Not judged by its `initialize` (`crate::bridge::opening`): the answer is the other
    // machine's daemon, not this folder's `serve`.
    let opened = crate::bridge::opening::Opened::default();
    crate::bridge::carry(stdio, daemon, opened)
        .await
        .map_err(|error| error.to_string())
}
