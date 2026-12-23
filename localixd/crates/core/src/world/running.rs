//! How long this run of the daemon has gone on, and its version.

use localixd_contracts::acp::Error;
use localixd_contracts::ext::machine::DaemonInfo;
use localixd_contracts::wire::Count;

use super::World;

/// The daemon's version, start and uptime, as `_ai.localix/machine/info` and
/// `_ai.localix/daemon/info` both say them.
///
/// # Errors
/// `-32603` when the clock gave no start (a wall clock past the year 9999).
pub(crate) fn running(world: &World) -> Result<DaemonInfo, Error> {
    let started_at = world.started_at().ok_or_else(Error::internal_error)?;
    let uptime = Count::new(world.now().as_millis() / 1000)
        .map_err(|_out_of_range| Error::internal_error())?;
    Ok(DaemonInfo {
        version: world.version().to_owned(),
        started_at,
        uptime_seconds: uptime,
    })
}
