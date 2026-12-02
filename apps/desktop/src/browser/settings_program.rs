//! The localixd the person chose for the chats in Settings: a program's absolute path, kept as
//! they gave it, or none for the one found where it is kept (`update::localixd`). A path that is
//! no program is refused as it is chosen, so the chats never start a file that cannot run.

use std::os::unix::fs::PermissionsExt as _;
use std::path::Path;

use serde_json::Value;

/// The program `chosen` names (`null` for none); why it cannot be one.
pub(super) fn chosen(chosen: &Value) -> Result<Option<String>, String> {
    let Some(path) = chosen.as_str() else {
        return match chosen {
            Value::Null => Ok(None),
            Value::Bool(_)
            | Value::Number(_)
            | Value::String(_)
            | Value::Array(_)
            | Value::Object(_) => Err("localixd is chosen by its path".into()),
        };
    };
    let program = Path::new(path);
    if !program.is_absolute() {
        return Err(format!("{path} is not a full path"));
    }
    let meta = std::fs::metadata(program).map_err(|why| format!("{path}: {why}"))?;
    if !meta.is_file() || meta.permissions().mode() & 0o111 == 0 {
        return Err(format!("{path} is not a program"));
    }
    Ok(Some(path.to_string()))
}
