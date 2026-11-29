//! Who the person's notes about a tab reach: the tab's owner, and the agent's session in the
//! terminal the tab was opened from, whatever project the call that opened it named.

use super::*;
use crate::browser::Sent;

/// An event told: its name, its owner, the terminal its tab was opened from, its params.
type Told = (String, Option<String>, Option<String>, Value);

/// The desk's events, and who listens to them: a subscriber is an owner, and the terminal it
/// runs in.
#[derive(Default)]
struct Heard {
    told: Mutex<Vec<Told>>,
    listeners: Mutex<Vec<(String, Option<String>)>>,
}

impl Events for Heard {
    fn publish(&self, event: &str, owner: Option<&str>, from: Option<&str>, params: Value) {
        let told = (
            event.into(),
            owner.map(String::from),
            from.map(String::from),
            params,
        );
        crate::lock(&self.told).push(told);
    }

    fn publish_project(&self, _event: &str, _project: ProjectId, _params: Value) {}

    fn listening(&self, _event: &str, owner: &str, from: Option<&str>) -> bool {
        (crate::lock(&self.listeners).iter()).any(|(theirs, in_terminal)| {
            theirs == owner || (from.is_some() && in_terminal.as_deref() == from)
        })
    }
}

fn desk_heard(heard: &Arc<Heard>) -> Arc<Desk> {
    let events: Arc<dyn Events> = Arc::<Heard>::clone(heard);
    Desk::new(
        None,
        false,
        std::env::temp_dir().join("desk-test-shots"),
        events,
        Arc::new(crate::store::Store::memory().unwrap()),
    )
}

const OPEN: &str =
    r#"{"action": "open", "kind": "terminal", "command": "sleep 20", "yield_ms": 200}"#;

/// An agent's session of project A runs in terminal `t1`; from its Bash, after a `cd` into
/// repository B, it opens `t2` as B's: the person's note about `t2` reaches the session's
/// watcher, which subscribed as A's from `t1`.
#[test]
fn a_note_about_a_tab_opened_as_another_project_reaches_the_session_that_opened_it() {
    let heard = Arc::new(Heard::default());
    let desk = desk_heard(&heard);
    let (a_folder, b_folder) = (Scratch::new(), Scratch::new());
    let a = caller(&desk, a_folder.path(), None);
    let b = caller(&desk, b_folder.path(), None);
    let open: Value = serde_json::from_str(OPEN).unwrap();
    desk.window(&a.call(), &open).unwrap();
    let from_t1 = Call {
        from: Some("t1"),
        ..b.call()
    };
    desk.window(&from_t1, &open).unwrap();

    desk.person_says("t2", "this button is wrong");
    assert!(desk.feed.settled(std::time::Duration::from_secs(5)));
    {
        let told = crate::lock(&heard.told);
        let comment = (told.iter())
            .find(|(event, ..)| event == "comment/added")
            .unwrap();
        // Kept for the tab's owner, and told to the terminal it was opened from as well.
        assert_eq!(comment.1.as_deref(), Some(b.owner.as_str()), "{told:?}");
        assert_eq!(comment.2.as_deref(), Some("t1"), "{told:?}");
    }
    // The watcher of A in t1 is given it again as it subscribes, and acknowledges it as A's.
    let pending = desk.pending(&a.owner, Some("t1"));
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].text, "this button is wrong");
    // A session of A in another terminal is not given it.
    assert!(desk.pending(&a.owner, Some("t9")).is_empty());
    desk.acknowledge(&a.owner, Some("t1"), &[pending[0].id]);
    assert!(desk.pending(&b.owner, None).is_empty());
    assert!(desk.said(&b.owner, None).is_none());

    // The pull path too: A's next call from t1 carries what was said about t2.
    desk.person_says("t2", "and this title");
    let said = desk.said(&a.owner, Some("t1")).unwrap();
    assert!(said.contains("and this title"), "{said}");
    assert!(desk.said(&b.owner, None).is_none());
    desk.shutdown();
}

/// After Send the desk says whether a listening session has the note, or it is kept for the
/// agent's next call: the strip says which.
#[test]
fn a_note_sent_says_whether_a_session_heard_it_or_it_waits() {
    let heard = Arc::new(Heard::default());
    let desk = desk_heard(&heard);
    let (a_folder, b_folder) = (Scratch::new(), Scratch::new());
    let a = caller(&desk, a_folder.path(), None);
    let b = caller(&desk, b_folder.path(), None);
    let open: Value = serde_json::from_str(OPEN).unwrap();
    desk.window(&a.call(), &open).unwrap();
    let from_t1 = Call {
        from: Some("t1"),
        ..b.call()
    };
    desk.window(&from_t1, &open).unwrap();

    assert_eq!(desk.person_says("t2", "nobody listens"), Some(Sent::Kept));
    // The session of A subscribes from t1: B's tab it opened is heard there.
    crate::lock(&heard.listeners).push((a.owner, Some("t1".into())));
    assert_eq!(desk.person_says("t2", "now it does"), Some(Sent::Heard));
    // A tab nobody owns keeps nothing, and says nothing.
    assert_eq!(desk.person_says("w9", "no such tab"), None);
    desk.shutdown();
}
