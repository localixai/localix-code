//! `serve`'s listeners bound as the settings decided (`ListenPlan`: its flags over `daemon.toml`
//! over the defaults): the socket it claimed, then the TCP port when one is set, taken after the
//! socket so a second `serve` is refused first. The start's log says what is listened on and where
//! each value came from, and warns when a port other machines reach carries tokens in the clear.

use localixd_config::daemon::{ListenPlan, Port};
use localixd_core::{Level, Log};
use localixd_transport::{Socket, Tcp, TransportError};

use super::gate::Way;
use super::{ListenSetup, Listening, start};

/// Binds what `plan` says and starts listening.
///
/// # Errors
/// [`TransportError::Bind`] when the TCP port is taken or not this machine's.
pub async fn bind(
    socket: Socket,
    plan: &ListenPlan,
    setup: &ListenSetup,
) -> Result<Listening, TransportError> {
    let tcp = match &plan.port {
        Some(port) => {
            let address = port.tcp();
            let bound = Tcp::bind(&address.host.to_string(), address.port).await?;
            Some((bound, port.clone()))
        }
        None => None,
    };
    let log = setup.log;
    log.write(&Log::new(Level::Info, "socket.listening").with("path", socket.path().display()));
    if let Some((bound, port)) = &tcp {
        log.write(&said(plan, port, bound.port().unwrap_or(0)));
        if let Port::Network { tcp, .. } = port {
            let said = Log::new(Level::Warn, "tcp.insecure")
                .with("host", tcp.host)
                .with("reason", "tokens cross the network in plain ws://");
            log.write(&said);
        }
    }
    let mut streams: Vec<_> = pages(plan, setup).await.into_iter().collect();
    streams.extend(door(plan, setup).await?);
    Ok(start(socket, tcp, streams, setup))
}

/// The pages' own port (`[listen] local`, `docs/link.md`, "The same stream on this machine"),
/// bound while no TCP port is set and the link's keeper can answer a page; one another program
/// holds is said once, and pages reach this machine through the relay.
async fn pages(plan: &ListenPlan, setup: &ListenSetup) -> Option<(Tcp, Port, Way)> {
    let address = plan.local.filter(|_| setup.link.is_some())?;
    let log = setup.log;
    match Tcp::bind(&address.host.to_string(), address.port).await {
        Ok(bound) => {
            let said = Log::new(Level::Info, "local.listening").with("address", address);
            log.write(&said);
            Some((bound, Port::Loopback(address), Way::Pages))
        }
        Err(error) => {
            let said = Log::new(Level::Warn, "local.unbound").with("error", error);
            log.write(&said);
            None
        }
    }
}

/// The network door (`[listen] door`, `docs/link.md`, "The network door"), bound while the link's
/// keeper can answer a device's stream: set by the person, so an address that cannot be taken
/// stops `serve` as the TCP port does.
///
/// # Errors
/// [`TransportError::Bind`] when the address is taken or not this machine's.
async fn door(
    plan: &ListenPlan,
    setup: &ListenSetup,
) -> Result<Option<(Tcp, Port, Way)>, TransportError> {
    let Some(address) = plan.door.filter(|_| setup.link.is_some()) else {
        return Ok(None);
    };
    let bound = Tcp::bind(&address.host.to_string(), address.port).await?;
    let taken = bound.port().unwrap_or(address.port);
    let said = Log::new(Level::Info, "door.listening")
        .with("host", address.host)
        .with("port", taken);
    setup.log.write(&said);
    Ok(Some((bound, Port::Door(address), Way::Door)))
}

/// `tcp.listening`: the address, the port taken, who may connect, and where each came from.
fn said(plan: &ListenPlan, port: &Port, taken: u16) -> Log {
    let allow = match port {
        Port::Loopback(_) => "this machine".to_owned(),
        Port::Network { allow, .. } => format!("this machine,{allow}"),
        Port::Door(_) => "any peer".to_owned(),
    };
    Log::new(Level::Info, "tcp.listening")
        .with("host", port.tcp().host)
        .with("port", taken)
        .with("from", plan.from.tcp.as_str())
        .with("allow", allow)
        .with("allow_from", plan.from.allow.as_str())
        .with("insecure", matches!(port, Port::Network { .. }))
        .with("insecure_from", plan.from.insecure.as_str())
        .with("origins", plan.origins.len())
        .with("origins_from", plan.from.origins.as_str())
}
