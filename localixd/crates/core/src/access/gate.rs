//! Every capability a call needs, and the device's decision for each: the method's row says the
//! capability and what in the params it is for; the call's folder, harness, MCP servers and a move
//! to another harness add their own. A folder is refused here when it is relative or the daemon's
//! own (S2), before any decision. A refusal for want of access is `-32003` with why in its data.

use localixd_contracts::access::{
    ACCESS_REFUSED, AskTarget, Capability, Decision, DeviceGrant, PathFlavor, RefusalReason,
};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::terminals::TerminalSource;
use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::protocol::Target;
use serde_json::json;

use super::address::reaches_this_machine_http;
use super::touches::{Touched, picked_harness};
use localixd_contracts::acp::McpServer;

/// One capability a call needs, for what it touches.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Need {
    /// The capability.
    pub capability: Capability,
    /// What of the device's folders and harnesses it is for.
    pub target: AskTarget,
}

/// What of a call the needs are read from, owned, so a call held for a lookup keeps it.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Reach {
    pub(super) session: Option<SessionId>,
    pub(super) cwd: Option<String>,
    pub(super) root: Option<String>,
    /// The harness a new session would start in: the one asked for, else the default.
    pub(super) picked: Option<HarnessId>,
    pub(super) servers: bool,
    pub(super) local_servers: bool,
    pub(super) moved: Option<HarnessId>,
    pub(super) initial: Option<Vec<HarnessId>>,
    /// What a terminal opened runs.
    pub(super) terminal: Option<TerminalSource>,
    /// Whether the folder the call names is its real path already, read by the gate: a link
    /// inside a granted folder that points outside it is decided by where it points.
    pub(super) real: bool,
    /// How this machine writes a path: what is absolute, how a folder is walked and compared.
    pub(super) paths: PathFlavor,
}

/// Whether an MCP server a request names runs as a program here or reaches this machine's own
/// or private addresses (S1): a stdio server is a program the daemon would start, and a kind v2
/// adds later counts as one until it is decided. An `acp` server is the client's own, reached
/// only over its own connection (the daemon's bridge asks that client, `sessions/bridge.rs`):
/// nothing here is started or dialled for it, so it never needs `mcp.local`.
#[must_use]
pub fn reaches_here(server: &McpServer) -> bool {
    if let McpServer::Http(http) = server {
        return reaches_this_machine_http(&http.url);
    }
    if let McpServer::Acp(_) = server {
        return false;
    }
    true
}

impl Reach {
    /// What `touched` names; `pick` is the harness a new session would start in for what its
    /// `_meta` asks.
    pub(super) fn of(
        touched: &Touched<'_>,
        pick: impl FnOnce(Option<&str>) -> Option<HarnessId>,
    ) -> Self {
        let harness = |text: &str| HarnessId::try_from(text.to_owned()).ok();
        let initial = (!touched.initial.is_empty()).then(|| {
            touched
                .initial
                .iter()
                .filter_map(|entry| picked_harness(&entry.config_id.0, &entry.value))
                .filter_map(harness)
                .collect()
        });
        Self {
            session: touched.session.map(|id| SessionId::new(id.to_owned())),
            cwd: touched.cwd.map(|cwd| cwd.to_string_lossy().into_owned()),
            root: touched.root.map(str::to_owned),
            picked: pick(super::boundary::asked_harness(touched.meta)),
            servers: !touched.servers.is_empty(),
            local_servers: touched.servers.iter().any(reaches_here),
            moved: touched
                .option
                .and_then(|(config, value)| picked_harness(config, value))
                .and_then(harness),
            initial,
            terminal: touched.terminal.cloned(),
            real: false,
            paths: PathFlavor::Posix,
        }
    }

    /// The folder `target` decides on, while its real path is not known yet: a relative one is
    /// never read (the gate refuses it as written).
    pub(super) fn unread(&self, target: Target) -> Option<&str> {
        let folder = match target {
            Target::New | Target::Open | Target::Terminal => self.cwd.as_deref(),
            Target::Root => self.root.as_deref(),
            Target::Nothing | Target::Session | Target::Option | Target::Harness => None,
        };
        folder.filter(|folder| !self.real && self.paths.is_absolute(folder))
    }

    /// Takes the folder's real path as the machine read it; none (nothing there, not a folder)
    /// keeps the folder as written, which the session's own read then refuses.
    pub(super) fn read_as(&mut self, target: Target, real: Option<String>) {
        self.real = true;
        let Some(real) = real else { return };
        match target {
            Target::New | Target::Open | Target::Terminal => self.cwd = Some(real),
            Target::Root => self.root = Some(real),
            Target::Nothing | Target::Session | Target::Option | Target::Harness => {}
        }
    }
}

impl Reach {
    /// The same, read as `paths` writes a path.
    #[must_use]
    pub const fn reading(mut self, paths: PathFlavor) -> Self {
        self.paths = paths;
        self
    }

    /// The same, naming `cwd` as the folder a session is made or opened in.
    #[must_use]
    pub fn with_cwd(mut self, cwd: &str) -> Self {
        self.cwd = Some(cwd.to_owned());
        self
    }

    /// The same, naming `root` as the folder a files call works on.
    #[must_use]
    pub fn with_root(mut self, root: &str) -> Self {
        self.root = Some(root.to_owned());
        self
    }

    /// The same, naming `source` as what a terminal opened runs.
    #[must_use]
    pub fn with_terminal(mut self, source: TerminalSource) -> Self {
        self.terminal = Some(source);
        self
    }

    /// The same, naming `harness` as the one a call is passed through to.
    #[must_use]
    pub fn with_harness(mut self, harness: Option<HarnessId>) -> Self {
        self.picked = harness;
        self
    }
}

/// `-32602` with the SDK's wording (`Invalid params: …`) and `data` naming what was refused.
fn invalid(key: &str, value: &str, why: &str) -> Error {
    Error::new(-32602, format!("Invalid params: {why}")).data(json!({ key: value }))
}

/// A folder a request names, as checked: absolute (S2), walked (`.`, `..`), and not the daemon's
/// own folder (`own`), which no session starts or works in whatever the grant.
fn folder_of(
    paths: PathFlavor,
    key: &str,
    given: &str,
    own: Option<&str>,
) -> Result<String, Error> {
    let Some(folder) = paths.normal(given) else {
        return Err(invalid(key, given, "the folder must be an absolute path"));
    };
    if own.is_some_and(|own| paths.within(&folder, own)) {
        return Err(invalid("folder", &folder, "a folder of the daemon's own"));
    }
    Ok(folder)
}

fn at(folder: Option<String>, harness: Option<HarnessId>) -> AskTarget {
    AskTarget { folder, harness }
}

/// Every capability a call needs. `place` is the session's folder and harness, when the call names
/// one the daemon knows.
///
/// # Errors
/// `-32602` for a folder that is relative or the daemon's own.
pub fn needs_of(
    capability: Capability,
    target: Target,
    reach: &Reach,
    place: Option<&AskTarget>,
    own: Option<&str>,
) -> Result<Vec<Need>, Error> {
    let need = |target: AskTarget| Need { capability, target };
    let session = || place.cloned().unwrap_or_default();
    let cwd = |reach: &Reach| {
        reach
            .cwd
            .as_deref()
            .map(|cwd| folder_of(reach.paths, "cwd", cwd, own))
            .transpose()
    };
    Ok(match target {
        Target::Nothing => vec![need(AskTarget::default())],
        // A device's harnesses bound it: one not among them is refused (`decision_for`).
        Target::Harness => vec![need(at(None, reach.picked.clone()))],
        Target::Session => vec![need(session())],
        Target::Option => {
            let known = session();
            let moved = reach
                .moved
                .clone()
                .filter(|moved| known.harness.as_ref() != Some(moved));
            let mut needs = vec![need(known.clone())];
            // A move starts a session in the other harness: what `session/new` there needs.
            if let Some(moved) = moved {
                needs.push(Need {
                    capability: Capability::SessionsStart,
                    target: at(known.folder, Some(moved)),
                });
            }
            needs
        }
        Target::New => {
            let place = at(cwd(reach)?, reach.picked.clone());
            let mut needs = vec![need(place.clone())];
            servers(&mut needs, reach, &place, false);
            if let Some(moves) = &reach.initial {
                needs.push(Need {
                    capability: Capability::SessionsConfigure,
                    target: place.clone(),
                });
                let moved = moves.iter().filter(|h| place.harness.as_ref() != Some(*h));
                needs.extend(moved.map(|harness| Need {
                    capability: Capability::SessionsStart,
                    target: at(place.folder.clone(), Some(harness.clone())),
                }));
            }
            needs
        }
        Target::Open => {
            let known = session();
            let mut needs = vec![need(known.clone())];
            let opened = match cwd(reach)? {
                Some(folder) => {
                    let opened = at(Some(folder), known.harness);
                    needs.push(need(opened.clone()));
                    opened
                }
                None => known,
            };
            servers(&mut needs, reach, &opened, true);
            needs
        }
        Target::Root => {
            let root = reach.root.as_deref().unwrap_or_default();
            vec![need(at(
                Some(folder_of(reach.paths, "cwd", root, own)?),
                None,
            ))]
        }
        // What the source runs decides the capability; the folder is checked whatever it is (S2).
        // A sign-in program may name none: it runs in its harness's home, no folder of the
        // person's, and any other terminal must.
        Target::Terminal => {
            let signing_in = matches!(reach.terminal, Some(TerminalSource::SignIn { .. }));
            let folder = match reach.cwd.as_deref() {
                Some(cwd) => Some(folder_of(reach.paths, "cwd", cwd, own)?),
                None if signing_in => None,
                None => return Err(invalid("cwd", "", "a folder to run in is needed")),
            };
            match &reach.terminal {
                Some(source) => vec![crate::terminals::need_of(capability, source, folder)],
                None => vec![need(at(folder, None))],
            }
        }
    })
}

/// What the MCP servers a request names add: starting the session with them when opening one
/// that exists, and `mcp.local` when one runs here or reaches this machine (S1).
fn servers(needs: &mut Vec<Need>, reach: &Reach, place: &AskTarget, opening: bool) {
    if !reach.servers {
        return;
    }
    if opening {
        needs.push(Need {
            capability: Capability::SessionsStart,
            target: place.clone(),
        });
    }
    if reach.local_servers {
        needs.push(Need {
            capability: Capability::McpLocal,
            target: AskTarget::default(),
        });
    }
}

/// Whether `grant` allows `capability` outright on a folder and a harness (none: any): an `ask`
/// is no, for the families that decide a call themselves and ask no one (the work, the computer).
#[must_use]
pub fn allows(
    grant: &DeviceGrant,
    capability: Capability,
    folder: Option<&str>,
    harness: Option<&HarnessId>,
) -> bool {
    let target = AskTarget {
        folder: folder.map(str::to_owned),
        harness: harness.cloned(),
    };
    decision_for(grant, &Need { capability, target }, false) == Decision::Allow
}

/// The device's decision for one need. Its folders and harnesses bound every capability that names
/// a session, not only the scoped ones; a capability the owner allowed for this connection
/// (`allowed`) counts as allowed where the grant says ask.
#[must_use]
pub fn decision_for(grant: &DeviceGrant, need: &Need, allowed: bool) -> Decision {
    let decision = grant.decide(need.capability, &need.target);
    if decision == Decision::Deny || (!need.capability.scoped() && !grant.reaches(&need.target)) {
        return Decision::Deny;
    }
    if decision == Decision::Ask && allowed {
        return Decision::Allow;
    }
    decision
}

/// The `-32003` refusal, its message the one a client is told and its data saying which
/// capability and why.
#[must_use]
pub fn refusal(reason: RefusalReason, capability: Option<Capability>) -> Error {
    let name = capability.map(Capability::as_str);
    let said = match reason {
        RefusalReason::NotGranted => {
            format!("this device may not do that ({})", name.unwrap_or("access"))
        }
        RefusalReason::Denied => format!("the owner said no to {}", name.unwrap_or("that")),
        RefusalReason::Timeout => format!(
            "nobody answered whether this device may {}",
            name.unwrap_or("do that")
        ),
        RefusalReason::NobodyToAsk => format!(
            "{} needs the owner's yes, and no device that manages devices is here",
            name.unwrap_or("that")
        ),
        RefusalReason::Revoked => "this device was revoked".to_owned(),
        RefusalReason::NoRole => format!(
            "this device has no role on this machine yet: a device that manages devices gives \
             it one ({})",
            name.unwrap_or("access")
        ),
        RefusalReason::NotHere => format!(
            "only a client on the computer itself may do that ({})",
            name.unwrap_or("access")
        ),
    };
    // The contract's `AccessRefusal`: why, and what when it has a name.
    let mut data = serde_json::Map::with_capacity(2);
    if let Ok(reason) = serde_json::to_value(reason) {
        data.insert("reason".to_owned(), reason);
    }
    if let Some(capability) = name {
        data.insert("capability".to_owned(), capability.into());
    }
    Error::new(ACCESS_REFUSED, said).data(serde_json::Value::Object(data))
}
