//! A line of a harness's session file as another program writes it (V5), held to turn marks
//! (`localixd_core::index::TurnMarks`, `docs/harnesses.md` "turns"): any bytes, as text. Nothing
//! panics; a line that is not a JSON object says nothing; a turn a line names is never empty.

#![no_main]

use libfuzzer_sys::fuzz_target;
use localixd_contracts::meta::TurnStop;
use localixd_core::index::{Mark, Seen, TurnMarks};
use localixd_core::sessions::Match;

fn field(path: &[&str], is: &[&str]) -> Match {
    Match {
        field: path.iter().map(|key| (*key).to_owned()).collect(),
        is: is.iter().map(|value| (*value).to_owned()).collect(),
    }
}

fn marks() -> TurnMarks {
    let turn = Some(vec!["payload".to_owned(), "0".to_owned(), "id".to_owned()]);
    TurnMarks {
        began: vec![Mark {
            all: vec![field(&["type"], &["user"]), field(&["side"], &["false"])],
            not: vec![field(
                &["message", "content", "0", "type"],
                &["tool_result"],
            )],
            turn: turn.clone(),
        }],
        ended: vec![(
            Mark {
                all: vec![field(&["type"], &["done", "1", "true"])],
                not: Vec::new(),
                turn,
            },
            TurnStop::EndTurn,
        )],
    }
}

fuzz_target!(|data: &[u8]| {
    let line = String::from_utf8_lossy(data);
    let seen = marks().seen(&line);
    if seen.is_some() {
        assert!(
            line.trim_start().starts_with('{'),
            "only an object says anything: {line}"
        );
    }
    if let Some(Seen::Began(Some(turn)) | Seen::Ended(_, Some(turn))) = seen {
        assert!(!turn.is_empty());
    }
});
