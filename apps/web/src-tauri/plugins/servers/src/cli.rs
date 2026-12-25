//! Localix CLI, the agent that comes in the system, put into a server exactly as localixd would have
//! installed it, so a new server has an agent with nothing more downloaded; then localixd's list of what it can run
//! is read, and the step fails with why when it is not in it. Every other agent is localixd's to
//! install, from the window's own catalogue. The line and what is read back are pure; [`put`] runs
//! them on the phone.

use serde::Deserialize;
use serde_json::{Map, Value, json};

/// Its id in the agents' registry.
const HARNESS: &str = "localix-cli";

/// The line that puts Localix CLI in from the system itself (`system/Dockerfile`), as localixd would
/// have installed it: its folder, and its entry beside whatever else is installed. One that is there
/// already, newer by now, stays; a system made before it was carried installs it as any other.
pub const PUT: &str = r#"set -e
from=/usr/local/share/localix; home=/root/.localixd; list=$home/harnesses.installed.json
[ -e "$home/agents/localix-cli" ] && exit 0
[ -e "$from/installed.json" ] || exec localixd harness add localix-cli --force
mkdir -p "$home/agents"
[ -e "$list" ] || echo '[]' > "$list"
jq -s '(.[0] | map(select(.id != "localix-cli"))) + .[1]' "$list" "$from/installed.json" > "$list.new"
cp -a "$from/localix-cli" "$home/agents/localix-cli"
mv "$list.new" "$list"
"#;

/// Its settings, in a server.
pub const SETTINGS: &str = "root/.config/llx/settings.json";
/// Their folder.
pub const SETTINGS_FOLDER: &str = "root/.config/llx";

/// The commands its default mode runs unasked on a phone: they read, and reach nothing.
const READS: [&str; 11] = [
    "bash(echo *)",
    "bash(ls)",
    "bash(ls *)",
    "bash(pwd)",
    "bash(cat *)",
    "bash(head *)",
    "bash(tail *)",
    "bash(wc *)",
    "bash(rg *)",
    "bash(git status)",
    "bash(git diff)",
];

/// Its settings as they are read: none for a file that is no object, the person's to mend.
pub fn settings_of(existing: Option<&str>) -> Option<Map<String, Value>> {
    match existing.map(str::trim) {
        None | Some("") => Some(Map::new()),
        Some(text) => match serde_json::from_str(text) {
            Ok(Value::Object(object)) => Some(object),
            _ => None,
        },
    }
}

/// Its settings for a phone, or none when there is nothing to write. Its own sandbox lets a command
/// on Linux only read, and many phones have none at all, so a model that writes by the shell could
/// change nothing. On a phone the system is the boundary: a command runs as it is, each with the
/// person's yes, the files of the project are changed as everywhere, and what only reads is not
/// asked. A default mode of the person's own stays theirs.
pub fn on_phone(existing: Option<&str>) -> Option<String> {
    let mut settings = settings_of(existing)?;
    let modes = settings.entry("modes").or_insert_with(|| json!({}));
    let modes = modes.as_object_mut()?;
    if modes.contains_key("default") {
        return None;
    }
    let mut allow = vec!["apply_patch(**)"];
    allow.extend(READS);
    modes.insert(
        "default".to_owned(),
        json!({
            "reach": "anything",
            "allow": allow,
            "deny": ["apply_patch(.git/**)"],
            "description": "Changes the project's files; asks before a command.",
        }),
    );
    Some(format!("{:#}\n", Value::Object(settings)))
}

/// localixd's command that lists the harnesses it can run, as JSON.
pub const LIST: &str = "localixd harnesses --json";

/// Whether localixd's list (`localixd harnesses --json`) holds Localix CLI as one it can run (ready,
/// or older than it was tested with); else why not.
pub fn ready(listed: &str) -> Result<(), String> {
    #[derive(Deserialize)]
    struct Listed {
        id: String,
        state: State,
    }
    #[derive(Deserialize)]
    struct State {
        kind: String,
        command: Option<String>,
    }
    // Only the list is read: a line the command wrote to its errors may come before it.
    let list = match (listed.find('['), listed.rfind(']')) {
        (Some(start), Some(end)) if start < end => &listed[start..=end],
        _ => listed,
    };
    let Ok(listed) = serde_json::from_str::<Vec<Listed>>(list) else {
        let said = listed.trim().lines().last().unwrap_or("nothing");
        return Err(format!("localixd did not list its agents: {said}"));
    };
    let found = listed.iter().find(|entry| entry.id == HARNESS);
    let why = match found.map(|entry| &entry.state) {
        None => "it does not list it".to_owned(),
        Some(state) if state.kind == "ready" || state.kind == "outdated" => return Ok(()),
        Some(State {
            command: Some(command),
            ..
        }) => format!("it needs {command}"),
        Some(state) => format!("it is {}", state.kind),
    };
    Err(format!("localixd cannot run Localix CLI yet: {why}"))
}

/// Puts it into server `id` and sees that localixd can run it.
#[cfg(target_os = "android")]
pub(super) fn put(
    manager: &super::manager::Manager,
    id: &str,
    teller: &mut super::run::Teller<'_>,
) -> std::io::Result<()> {
    super::run::shell(manager, id, PUT, teller, |_, _| {})?;
    teller.tell(None, "Checking that it runs");
    let ran = super::run::untold(manager, id, LIST, teller)?;
    if !ran.status.success() {
        return Err(std::io::Error::other(ran.last()));
    }
    ready(&ran.said.join("\n")).map_err(std::io::Error::other)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_is_ready_when_localixd_lists_it_as_one_that_runs() {
        let listed = |state: &str| {
            format!("a line of its errors\n[{{\"id\":\"localix-cli\",\"state\":{state}}}]")
        };
        assert_eq!(ready(&listed(r#"{"kind":"ready"}"#)), Ok(()));
        assert_eq!(
            ready(&listed(r#"{"kind":"missing","command":"llx"}"#)),
            Err("localixd cannot run Localix CLI yet: it needs llx".to_owned())
        );
        assert_eq!(
            ready("[]"),
            Err("localixd cannot run Localix CLI yet: it does not list it".to_owned())
        );
        assert_eq!(
            ready("localixd: no"),
            Err("localixd did not list its agents: localixd: no".to_owned())
        );
    }

    #[test]
    fn a_command_on_a_phone_runs_with_the_persons_yes_and_their_own_mode_stays() {
        let read = |text: Option<String>| {
            text.and_then(|text| serde_json::from_str::<Value>(&text).ok())
                .unwrap_or_default()
        };
        let now = read(on_phone(Some(r#"{"provider":"openai"}"#)));
        assert_eq!(now["provider"], "openai");
        assert_eq!(now["modes"]["default"]["reach"], "anything");
        let allow = now["modes"]["default"]["allow"].to_string();
        assert!(
            !allow.contains("\"bash\"") && !allow.contains("bash(*)"),
            "{allow}"
        );
        assert_eq!(on_phone(Some(&now.to_string())), None, "written once");
        assert_eq!(
            on_phone(Some(r#"{"modes":{"default":{"allow":["bash"]}}}"#)),
            None
        );
        assert_eq!(on_phone(Some("{broken")), None);
        assert_eq!(on_phone(Some(r#"{"modes":3}"#)), None);
    }

    #[test]
    fn it_downloads_nothing_and_never_takes_a_newer_one_back() {
        let kept = PUT.find("agents/localix-cli\" ] && exit 0");
        let copied = PUT.find("cp -a");
        assert!(kept.is_some() && kept < copied, "{PUT}");
        assert!(!PUT.contains("npm"));
    }
}
