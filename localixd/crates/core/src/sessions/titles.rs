//! A person's title over the harness's: a session renamed (`_ai.localix/session/rename`, kept by
//! the store and told to the list first) is told to every watcher as a `session_info_update`, and
//! a title its harness gives later reaches the watchers as the person's (D5: the daemon keeps the
//! titles people gave). The harness's own title is still kept, for the list beneath the person's;
//! until it gives one, the list has the first line of the session's first prompt ([`of_prompt`]).

use localixd_contracts::ids::SessionId;
use localixd_contracts::store::AUTO_TITLE_CHARS;
use serde_json::{Value, json};

use super::Sessions;
use crate::World;

/// The title a prompt gives its session: the first line with words in what the person typed (its
/// `text` blocks), as one line of at most [`AUTO_TITLE_CHARS`] characters; none for a prompt of
/// pictures or files alone.
pub(super) fn of_prompt(prompt: &Value) -> Option<String> {
    let typed = prompt.as_array()?.iter();
    let texts = typed
        .filter(|block| block["type"] == "text")
        .filter_map(|block| block["text"].as_str());
    texts.flat_map(str::lines).find_map(|line| {
        let words: Vec<&str> = line.split_whitespace().collect();
        let title: String = words.join(" ").chars().take(AUTO_TITLE_CHARS).collect();
        (!title.is_empty()).then_some(title)
    })
}

impl Sessions {
    /// A session was renamed: a live one's watchers hear the title now; one not live hears it
    /// from its record when it opens.
    pub(super) fn renamed(&mut self, world: &mut World, id: &SessionId, title: &str) {
        let Some(live) = self.live.get_mut(id) else {
            return;
        };
        live.person_title = Some(title.to_owned());
        let update = json!({ "sessionUpdate": "session_info_update", "title": title });
        self.broadcast(world, id, update, None);
    }

    /// A `session_info_update` of the harness as the watchers see it: its title the person's,
    /// when they gave one.
    pub(super) fn person_title(&self, id: &SessionId, update: &mut Value) {
        let given = self
            .live
            .get(id)
            .and_then(|live| live.person_title.as_deref());
        if let (Some(title), Some(said)) = (given, update.get_mut("title"))
            && said.is_string()
        {
            *said = title.into();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_prompt_names_its_session_by_the_first_line_typed() {
        let of = |blocks: Value| of_prompt(&blocks);
        let text = |text: &str| json!({ "type": "text", "text": text });
        let image = json!({ "type": "image", "data": "", "mimeType": "image/png" });
        assert_eq!(
            of(json!([image, text("\n  Fix   the\tlogin \nand more")])).as_deref(),
            Some("Fix the login")
        );
        assert_eq!(of(json!([image, text(" \n ")])), None);
        assert_eq!(of(Value::Null), None);
        let long = of(json!([text(&"é".repeat(500))])).unwrap();
        assert_eq!(long.chars().count(), AUTO_TITLE_CHARS);
    }
}
