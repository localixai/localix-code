//! The shortcuts that work in any app: New Session from Any App, the one that opens the small window (`crate::anywhere`), and the one
//! that goes to Localix Code and back (`small/front.rs`). The page
//! tells each one's chord from the one shortcut table as it starts and whenever the person changes it or takes it off, and
//! the system gives its press to the app alone. Needs no permission of the person's: the system tells the app of these
//! chords and of no other key. Two of them can be lent to an app in full screen: the system has them back for as long.

use std::collections::HashMap;
use std::sync::Mutex;

use localix_steady::steady;
use tauri::{AppHandle, Manager as _, Wry};
use tauri_plugin_global_shortcut::{Builder, GlobalShortcutExt as _, Shortcut, ShortcutState};

use super::keeper::held;
use super::small::front;
use super::{dock, menu};

/// The shortcuts that are lent.
const LENT: [&str; 2] = [crate::anywhere::KEY, front::KEY];

/// Chords, each with the id it is of.
type Named = Vec<(String, Shortcut)>;

/// The chords by the ids of the page's table.
#[derive(Default)]
struct Chords {
    /// What the person has.
    asked: HashMap<String, Shortcut>,
    /// What the system gives the app now.
    taken: HashMap<String, Shortcut>,
    lent: bool,
}

impl Chords {
    /// What the system is to give by now.
    fn wanted(&self) -> HashMap<String, Shortcut> {
        let mut wanted = self.asked.clone();
        wanted.retain(|id, _| !(self.lent && LENT.contains(&id.as_str())));
        wanted
    }

    /// What is given back, and then what is taken in its place. A chord that stays is in neither.
    fn changes(&self) -> (Named, Named) {
        let wanted = self.wanted();
        let but = |of: &HashMap<String, Shortcut>, other: &HashMap<String, Shortcut>| {
            let of = of
                .iter()
                .filter(|(id, chord)| other.get(*id) != Some(*chord));
            of.map(|(id, chord)| (id.clone(), *chord)).collect()
        };
        (but(&self.taken, &wanted), but(&wanted, &self.taken))
    }

    /// Has the system give what is wanted. What it would not give or take, by the shortcut: the others have theirs all the same,
    /// and it is tried again at the next change.
    fn settle(&mut self, app: &AppHandle) -> HashMap<String, String> {
        let system = app.global_shortcut();
        let (back, new) = self.changes();
        let mut refused = HashMap::new();
        for (id, chord) in back {
            match system.unregister(chord) {
                Ok(()) => drop(self.taken.remove(&id)),
                Err(why) => drop(refused.insert(id, why.to_string())),
            }
        }
        for (id, chord) in new {
            if refused.contains_key(&id) {
                continue;
            }
            match system.register(chord) {
                Ok(()) => drop(self.taken.insert(id, chord)),
                Err(why) => drop(refused.insert(id, why.to_string())),
            }
        }
        refused
    }
}

/// The chords the system gives the app.
#[derive(Default)]
pub(super) struct Taken(Mutex<Chords>);

/// The plugin that hears them.
pub(super) fn plugin() -> tauri::plugin::TauriPlugin<Wry> {
    Builder::new()
        .with_handler(|app, chord, event| {
            let id = {
                let taken = app.state::<Taken>();
                let chords = held(&taken.0);
                let mut all = chords.taken.iter();
                all.find(|(_, one)| *one == chord).map(|(id, _)| id.clone())
            };
            let Some(id) = id else { return };
            let down = event.state() == ShortcutState::Pressed;
            steady(|| does(app, &id, down));
        })
        .build()
}

/// The shortcut `id` went `down`, or was let go, which is something for one that is held alone.
fn does(app: &AppHandle, id: &str, down: bool) {
    if crate::anywhere::pressed(app, id, down) || !down {
        return;
    }
    if id == front::KEY {
        front::turns(app);
    } else {
        // The window comes in front on a new chat, as New Session does in the Dock's menu.
        dock::picked(app, dock::NEW.0);
    }
}

/// The table's chord as the system takes it; none for one it cannot read.
fn shortcut(keys: &str) -> Option<Shortcut> {
    menu::accelerator(keys)?.parse().ok()
}

/// The person's chord for the shortcut `id`: `keys` are taken from the system for it in place of its chord before; none gives that
/// back.
#[tauri::command]
pub(crate) fn anywhere(app: AppHandle, id: String, keys: Option<String>) -> Result<(), String> {
    let wanted = keys
        .map(|keys| shortcut(&keys).ok_or(format!("{keys} is no key the system takes")))
        .transpose()?;
    let state = app.state::<Taken>();
    let mut chords = held(&state.0);
    match wanted {
        Some(wanted) => drop(chords.asked.insert(id.clone(), wanted)),
        None => drop(chords.asked.remove(&id)),
    }
    // Every window's page tells the same chords: the one already taken stays.
    chords.settle(&app).remove(&id).map_or(Ok(()), Err)
}

/// Lends the chords of [`LENT`] to the app in front, or has them again.
pub(super) fn lends(app: &AppHandle, lent: bool) {
    let state = app.state::<Taken>();
    let mut chords = held(&state.0);
    if std::mem::replace(&mut chords.lent, lent) == lent {
        return;
    }
    for (id, why) in chords.settle(app) {
        eprintln!("Localix Code: the shortcut {id} is as it was: {why}");
    }
}

#[cfg(test)]
mod tests {
    use tauri_plugin_global_shortcut::{Code, Modifiers};

    use super::*;

    #[test]
    fn the_tables_chord_is_the_systems() {
        let held = Modifiers::CONTROL | Modifiers::ALT | Modifiers::SUPER;
        assert_eq!(
            shortcut("ctrl+alt+cmd+n"),
            Some(Shortcut::new(Some(held), Code::KeyN))
        );
    }

    #[test]
    fn every_key_a_person_can_record_is_read() {
        for key in "abcdefghijklmnopqrstuvwxyz0123456789[],./;'-=`\\".chars() {
            assert!(shortcut(&format!("alt+cmd+{key}")).is_some(), "{key}");
        }
        for key in ["enter", "tab", "space", "backspace", "delete", "up", "left"] {
            assert!(shortcut(&format!("alt+cmd+{key}")).is_some(), "{key}");
        }
    }

    #[test]
    fn the_space_bar_with_option_opens_the_small_window_and_with_shift_too_localix_code() {
        let (alt, both) = (Modifiers::ALT, Modifiers::ALT | Modifiers::SHIFT);
        assert_eq!(
            shortcut("alt+space"),
            Some(Shortcut::new(Some(alt), Code::Space))
        );
        assert_eq!(
            shortcut("alt+shift+space"),
            Some(Shortcut::new(Some(both), Code::Space))
        );
    }

    /// The chords as the system gives them once all that is wanted is done.
    fn settled(mut chords: Chords) -> Chords {
        chords.taken = chords.wanted();
        chords
    }

    #[test]
    fn a_full_screen_has_the_two_keys_and_the_app_has_them_again_after() {
        let all = [
            ("open-small", "alt+space"),
            ("open-code", "alt+shift+space"),
            ("new-work-session-anywhere", "ctrl+alt+cmd+n"),
        ];
        let asked = all.map(|(id, keys)| Some((id.to_owned(), shortcut(keys)?)));
        let mut chords = settled(Chords {
            asked: asked.into_iter().flatten().collect(),
            ..Chords::default()
        });
        assert_eq!(chords.taken.len(), 3);
        assert_eq!(chords.changes(), (vec![], vec![]), "each window tells them");
        chords.lent = true;
        let (back, new) = chords.changes();
        assert_eq!((back.len(), new.len()), (2, 0));
        assert!(back.iter().all(|(id, _)| LENT.contains(&id.as_str())));
        let mut chords = settled(chords);
        // Another chord is chosen meanwhile: the app has it once the full screen is left.
        if let Some(chord) = shortcut("alt+cmd+j") {
            chords.asked.insert("open-code".to_owned(), chord);
        }
        assert_eq!(chords.changes(), (vec![], vec![]));
        chords.lent = false;
        let (back, new) = chords.changes();
        assert_eq!((back.len(), new.len()), (0, 2));
        assert!(new.contains(&(
            "open-code".to_owned(),
            Shortcut::new(Some(Modifiers::ALT | Modifiers::SUPER), Code::KeyJ)
        )));
    }

    #[test]
    fn another_chord_takes_the_place_of_the_one_before() {
        let one = |keys| {
            shortcut(keys)
                .map(|chord| ("open-small".to_owned(), chord))
                .into_iter()
                .collect::<HashMap<_, _>>()
        };
        let chords = Chords {
            asked: one("alt+space"),
            taken: one("ctrl+alt+f"),
            lent: false,
        };
        let (back, new) = chords.changes();
        assert_eq!((back.len(), new.len()), (1, 1));
        assert_ne!(back, new);
    }
}
