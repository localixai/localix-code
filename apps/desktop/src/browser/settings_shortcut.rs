//! A shortcut the person changed in Settings: `{"shortcut": [id, chord]}`, a chord of the keys a
//! shortcut takes (a row of places takes modifiers with a digit, any other one key), or none to
//! take it off. Its own default again keeps nothing.

use std::collections::BTreeMap;

use serde_json::Value;

use super::shortcuts::{self, Chord};

/// `change`'s shortcut, if it names one, made to `shortcuts`; what was wrong with it.
pub(super) fn change(
    shortcuts: &mut BTreeMap<String, Option<String>>,
    change: &Value,
) -> Result<(), String> {
    if let Some([id, chord]) = change
        .get("shortcut")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
    {
        let id = id.as_str().ok_or("a shortcut is named by its id")?;
        let known = shortcuts::every().into_iter().find(|s| s.id == id);
        let known = known.ok_or_else(|| format!("no shortcut {id}"))?;
        let chord = match chord.as_str() {
            Some(keys) => Some(Chord::parse(keys).ok_or_else(|| format!("{keys} is no chord"))?),
            None => None,
        };
        // A row of places takes modifiers with a digit; a single shortcut, one key.
        let row = known.keys.ends_with("+digit");
        if let Some(chord) = &chord
            && (chord.key == "digit") != row
        {
            return Err(match row {
                true => format!("{} takes modifiers with a digit", known.title),
                false => format!("{} takes one key, not a row of digits", known.title),
            });
        }
        match chord {
            // Its own default again: nothing to keep.
            Some(chord) if Chord::parse(known.keys).as_ref() == Some(&chord) => {
                shortcuts.remove(id);
            }
            chord => {
                shortcuts.insert(id.to_string(), chord.as_ref().map(Chord::text));
            }
        }
    }
    Ok(())
}
