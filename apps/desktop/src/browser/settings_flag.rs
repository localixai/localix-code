//! A chat page's own preference kept for every page of the app: `{"flag": [name, yes]}`, a yes
//! kept, a no taken off. The pages remember nothing of their own (`tab_view::own_page`), so the
//! settings keep it, and every page is told them as it starts (`Settings::look`).

use std::collections::BTreeMap;

use serde_json::Value;

/// The longest name a page's flag takes.
const FLAG_NAME: usize = 64;

/// `change`'s page flag, `{"flag": [name, yes]}`, made to `flags`: a yes kept, a no taken off;
/// what was wrong with it. A name is a page's own, lowercase words joined by `-`.
pub(super) fn change(flags: &mut BTreeMap<String, bool>, change: &Value) -> Result<(), String> {
    let Some(said) = change.get("flag") else {
        return Ok(());
    };
    let Some([name, yes]) = said.as_array().map(Vec::as_slice) else {
        return Err("a flag is [name, yes]".into());
    };
    let name = name.as_str().ok_or("a flag is named")?;
    let named = !name.is_empty()
        && name.len() <= FLAG_NAME
        && name
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if !named {
        return Err(format!("no flag is named {name:?}"));
    }
    match yes.as_bool().ok_or("a flag is a yes or a no")? {
        true => drop(flags.insert(name.to_string(), true)),
        false => drop(flags.remove(name)),
    }
    Ok(())
}

#[cfg(test)]
#[path = "settings_flag_tests.rs"]
mod tests;
