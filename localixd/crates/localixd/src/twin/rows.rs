//! What `twin list --json` says of the machine's devices, read: each as a client is told of it, and
//! the first name a new one can have.

use localixd_contracts::ext::screens::{ScreenDevice, ScreenId, ScreenState};
use localixd_contracts::wire::Open;
use serde::Deserialize;

/// A row of `twin list --json`, what is read of it.
#[derive(Deserialize)]
pub(super) struct Row {
    pub(super) name: ScreenId,
    #[serde(default)]
    os: String,
    state: String,
    #[serde(default)]
    pub(super) machine: Option<Facts>,
}

#[derive(Default, Deserialize)]
pub(super) struct Facts {
    #[serde(default)]
    image: Option<String>,
    #[serde(default)]
    pub(super) suspendable: bool,
}

impl Row {
    /// The device as a client is told of it; none for one whose record the program cannot read:
    /// nothing can be done with it here.
    pub(super) fn device(self) -> Option<ScreenDevice> {
        let state = match self.state.as_str() {
            "running" => ScreenState::Running,
            "stopped" => ScreenState::Stopped,
            _ => return None,
        };
        Some(ScreenDevice {
            name: self.name.as_str().to_owned(),
            id: self.name,
            os: self.os,
            state: Open::Known(state),
            image: self.machine.and_then(|facts| facts.image),
            meta: None,
        })
    }
}

/// The rows of a list's answer. One that does not read (a newer program's) hides no other.
pub(super) fn rows(answer: &[u8]) -> Result<Vec<Row>, String> {
    let rows: Vec<serde_json::Value> =
        serde_json::from_slice(answer).map_err(|error| format!("twin list: {error}"))?;
    Ok(rows
        .into_iter()
        .filter_map(|row| serde_json::from_value(row).ok())
        .collect())
}

/// The first name of `kind` no device has: itself, then with a number after it.
pub(super) fn free(kind: &str, rows: &[Row]) -> Result<ScreenId, String> {
    (1..=rows.len() + 1)
        .map(|nth| match nth {
            1 => kind.to_owned(),
            _ => format!("{kind}-{nth}"),
        })
        .find(|name| rows.iter().all(|row| row.name.as_str() != name))
        .and_then(|name| ScreenId::try_from(name).ok())
        .ok_or_else(|| format!("no name is left for {kind}"))
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use serde_json::json;

    use super::*;

    /// A device a person can use is told; a record the program cannot read, and a row of a shape
    /// not known here, hide no other.
    #[test]
    fn the_programs_rows_are_devices() {
        let answer = json!([
            { "name": "phone", "os": "ios", "state": "stopped", "engine": "simulator" },
            { "name": "mac", "os": "macos", "state": "running",
              "machine": { "image": "tahoe", "suspendable": true, "cpus": 4 } },
            { "name": "broken", "state": "unknown", "error": "no record" },
            { "name": "--force", "os": "ios", "state": "running" },
        ]);
        let devices: Vec<_> = rows(answer.to_string().as_bytes())
            .unwrap()
            .into_iter()
            .filter_map(Row::device)
            .collect();
        assert_eq!(
            serde_json::to_value(devices).unwrap(),
            json!([
                { "id": "phone", "name": "phone", "os": "ios", "state": "stopped" },
                { "id": "mac", "name": "mac", "os": "macos", "state": "running",
                  "image": "tahoe" },
            ])
        );
        assert!(rows(b"twin 0.3").is_err());
    }
}
