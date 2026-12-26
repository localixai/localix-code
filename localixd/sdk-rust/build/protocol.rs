//! Writes the protocol from the daemon's two schemas (AGENTS.md D3): ACP v2 as the daemon pins it,
//! and the `_ai.localix/*` extension over it. They are read where the daemon keeps them, so there is
//! no second copy to fall behind.

use std::path::{Path, PathBuf};
use std::{env, fmt, fs};

use flowapi::{Documents, Severity};

const CONTRACTS: &str = "../crates/contracts";
const SCHEMAS: [&str; 2] = [
    "schema/acp-sdk/schema.unstable.json",
    "tests/fixtures/ai.localix.schema.json",
];

/// What a conversation takes, and nothing else: the program of an application is smaller by the
/// reading of all the others (the feature `all` has them).
const CONVERSATION: [&str; 8] = [
    "initialize",
    "session/new",
    "session/resume",
    "session/prompt",
    "_ai.localix/session/rename",
    "session/update",
    "session/request_permission",
    "elicitation/create",
];

/// What a question takes beside them (the feature `ask`).
const QUESTION: [&str; 6] = [
    "session/delete",
    "_ai.localix/usage/list",
    "session/cancel",
    "session/set_config_option",
    "_ai.localix/prefs/get",
    "_ai.localix/projects/list",
];

pub(crate) struct Failed(String);

impl fmt::Debug for Failed {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// Writes the module into `OUT_DIR`.
pub(crate) fn write() -> Result<(), Failed> {
    let set = |name: &str| env::var_os(name).ok_or_else(|| Failed(format!("{name} is not set")));
    let contracts = PathBuf::from(set("CARGO_MANIFEST_DIR")?).join(CONTRACTS);
    let mut texts = Vec::new();
    for name in SCHEMAS {
        let path = contracts.join(name);
        println!("cargo:rerun-if-changed={}", path.display());
        let text = fs::read_to_string(&path);
        texts.push((
            name,
            text.map_err(|e| Failed(format!("{}: {e}", path.display())))?,
        ));
    }
    let mut docs = Documents::new();
    let mut layers = Vec::new();
    for (name, text) in &texts {
        let added = docs.add(format!("file:///{name}"), text);
        layers.push(added.map_err(|d| Failed(format!("{name}: {d}")))?);
    }

    let (protocol, mut found) = flowapi_rpc::read(&docs, &layers);
    let (files, more) = if env::var_os("CARGO_FEATURE_ALL").is_some() {
        flowapi_rpc_rust::generate(&docs, &protocol)
    } else {
        let mut taken = CONVERSATION.to_vec();
        if env::var_os("CARGO_FEATURE_ASK").is_some() {
            taken.extend(QUESTION);
        }
        flowapi_rpc_rust::generate_only(&docs, &protocol, &taken)
    };
    found.extend(more);
    let errors = found.all().iter().filter(|d| d.severity == Severity::Error);
    let errors: Vec<_> = errors.map(ToString::to_string).collect();
    if !errors.is_empty() {
        return Err(Failed(errors.join("\n")));
    }
    let files = files.ok_or_else(|| Failed("flowapi wrote no files".to_owned()))?;
    let folder = PathBuf::from(set("OUT_DIR")?).join("protocol");
    for file in files {
        put(&folder.join(&file.path), &file.text)?;
    }
    Ok(())
}

fn put(path: &Path, text: &str) -> Result<(), Failed> {
    let folder = path.parent().unwrap_or(path);
    let done = fs::create_dir_all(folder).and_then(|()| fs::write(path, text));
    done.map_err(|e| Failed(format!("{}: {e}", path.display())))
}
