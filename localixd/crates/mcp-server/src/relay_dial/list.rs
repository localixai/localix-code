//! Listing, matching, and formatting an account's computers from the relay's `GET /v1/computers`.

use std::collections::BTreeMap;
use std::fmt::Write as _;

use localixd_contracts::relay::RelayUrl;
use localixd_contracts::wire::base64::decode_url;
use localixd_http::Client as HttpClient;
use serde::Deserialize;

/// Maximum bytes read from `GET /v1/computers` (S6).
const LIST_LIMIT_BYTES: u64 = 256 * 1024;

/// Actionable first-time setup instructions returned when an account has no linked computers yet,
/// so any MCP client agent can guide the user step by step.
pub(crate) const SETUP_GUIDE: &str = "\
No computers are linked to this Localix account yet. To connect a computer:

1. macOS (desktop app — Localix Code):
   - Install: `curl -fsSL https://raw.githubusercontent.com/localixai/localix-code/main/install.sh | sh`
     or download `Localix-Code-macos.dmg` from https://github.com/localixai/localix-code/releases/latest
   - Open Localix Code, sign in to the same Localix Account (GitHub or Google), and turn on Remote Access (Settings -> Computers, or the globe icon).

2. Linux server, VPS, or CLI-only Mac (`localixd`):
   - Install and sign in: `curl -fsSL https://dl.localix.ai/install.sh | sh`
     (on a headless machine, open the printed link and enter the code; to sign in again later, run `localixd login --code`)
   - Enable Remote Access: `localixd remote on` (check with `localixd remote status`)

Requirements:
- Sign in to the same Localix Account used to connect this MCP client.
- Keep `[relay] admission = \"account\"` in `~/.localixd/daemon.toml` (the default).
- Docs: localix.ai/code/docs/getting-started and localix.ai/code/docs/mcp

Once setup finishes, call `workspace(action=\"computers\")` again to confirm the computer is online.";

/// One computer entry returned by `GET /v1/computers`.
#[derive(Clone, Debug)]
pub(crate) struct RelayComputer {
    pub(crate) device: String,
    pub(crate) name: String,
    pub(crate) hostname: String,
    pub(crate) version: String,
    pub(crate) admission: String,
    pub(crate) remote: bool,
    pub(crate) online: bool,
    pub(crate) noise: Option<[u8; 32]>,
}

impl RelayComputer {
    pub(crate) fn is_reachable(&self) -> bool {
        self.online && self.noise.is_some() && self.admission == "account"
    }
}

#[derive(Deserialize)]
struct RawComputer {
    device: String,
    name: String,
    hostname: String,
    version: String,
    #[serde(default)]
    admission: String,
    #[serde(default)]
    remote: bool,
    #[serde(default)]
    online: bool,
    #[serde(default)]
    noise: Option<String>,
}

/// Fetches the account's registered computers from `GET {relay}/v1/computers`.
pub(crate) async fn list_computers(
    http: &HttpClient,
    relay: &RelayUrl,
    token: &str,
) -> Result<Vec<RelayComputer>, String> {
    let url = format!("{}/v1/computers", relay.address());
    let (status, body) = http
        .get_bearer(&url, token, LIST_LIMIT_BYTES)
        .await
        .map_err(|error| format!("could not reach relay: {error}"))?;
    match status {
        200 => {}
        401 => return Err("the relay refused the access token (401)".to_owned()),
        other => return Err(format!("the relay answered {other} for /v1/computers")),
    }
    let raw: Vec<RawComputer> = serde_json::from_slice(&body)
        .map_err(|error| format!("unreadable relay computer list: {error}"))?;
    let mut out = Vec::with_capacity(raw.len());
    for entry in raw {
        let noise = entry
            .noise
            .as_deref()
            .and_then(|b64| decode_url(b64).ok())
            .and_then(|bytes| <[u8; 32]>::try_from(bytes).ok());
        out.push(RelayComputer {
            device: entry.device,
            name: entry.name,
            hostname: entry.hostname,
            version: entry.version,
            admission: entry.admission,
            remote: entry.remote,
            online: entry.online,
            noise,
        });
    }
    Ok(out)
}

/// Matches a requested computer name, hostname, or device id/prefix against `computers`.
pub(crate) fn pick_computer<'a>(
    wanted: &str,
    computers: &'a [RelayComputer],
) -> Result<&'a RelayComputer, String> {
    if let Some(exact) = computers.iter().find(|c| c.device == wanted) {
        return Ok(exact);
    }
    let hits: Vec<&RelayComputer> = computers
        .iter()
        .filter(|c| {
            c.name.eq_ignore_ascii_case(wanted)
                || c.hostname.eq_ignore_ascii_case(wanted)
                || (wanted.len() >= 8 && c.device.starts_with(wanted))
        })
        .collect();
    match hits.as_slice() {
        [one] => Ok(one),
        [] => {
            if computers.is_empty() {
                return Err(SETUP_GUIDE.to_owned());
            }
            let names: Vec<String> = computers
                .iter()
                .map(|c| format!("{} ({})", c.name, c.device))
                .collect();
            Err(format!(
                "no computer matches `{wanted}`; available: {}",
                names.join(", ")
            ))
        }
        many => {
            let names: Vec<String> = many
                .iter()
                .map(|c| format!("{} ({})", c.name, c.device))
                .collect();
            Err(format!(
                "`{wanted}` matches several computers; pass the device id: {}",
                names.join(", ")
            ))
        }
    }
}

/// Formats `GET /v1/computers` output for the `list_computers` MCP tool.
pub(crate) fn format_computers(
    computers: &[RelayComputer],
    active_computer: Option<&str>,
    cwds: &BTreeMap<Option<String>, String>,
) -> String {
    if computers.is_empty() {
        return SETUP_GUIDE.to_owned();
    }
    let mut out = String::new();
    for computer in computers {
        let status = if computer.online {
            if computer.admission == "account" {
                "online"
            } else {
                "online (remote MCP requires admission = \"account\" in daemon.toml)"
            }
        } else if !computer.remote {
            "remote off"
        } else {
            "offline"
        };
        let active = if active_computer == Some(computer.device.as_str()) {
            " [active]"
        } else {
            ""
        };
        let cwd = cwds
            .get(&Some(computer.device.clone()))
            .map_or(String::new(), |dir| format!(", cwd: {dir}"));
        let _infallible = writeln!(
            out,
            "{} — {status}{active} (hostname: {}, id: {}, localixd {}{cwd})",
            computer.name, computer.hostname, computer.device, computer.version
        );
    }
    if out.ends_with('\n') {
        let _popped = out.pop();
    }
    out
}
