//! Tests of Settings in a work session: a document of the session's stack, the one in sight
//! kept, taken out whole as it closes.

use super::*;
use crate::layout::{Share, Tree};

fn session() -> Arranged {
    let stack = Tree::Stack {
        panes: vec!["t1".to_string(), "f1".to_string()],
        shown: "f1".to_string(),
    };
    let tree = Tree::Branch {
        across: true,
        children: vec![
            Share {
                share: 0.62,
                tree: stack,
            },
            Share {
                share: 0.38,
                tree: Tree::leaf("c1".to_string()),
            },
        ],
    };
    let tab = |tree: Tree<String>, docs: &[&str], work: i64| Arranging {
        all: tree.panes(),
        tree,
        focused: None,
        docs: docs.iter().map(ToString::to_string).collect(),
        whole: false,
        work: Some(work),
        named: None,
    };
    Arranged {
        window: 1,
        group: "a".into(),
        tabs: vec![
            tab(tree, &["t1", "f1"], 1),
            tab(Tree::stack_of("t2".to_string()), &["t2"], 2),
        ],
        shown: Some("f1".into()),
    }
}

#[test]
fn settings_is_a_document_of_the_session_it_opened_in_until_it_closes() {
    let mut arranged = session();
    let before = arranged.clone();
    assert_eq!(
        put(&mut arranged, "c1", None),
        Some(1),
        "any pane names its session"
    );
    let tab = &arranged.tabs[0];
    assert_eq!(tab.tree.stacked(), ["t1", "f1", "s1"]);
    assert_eq!(tab.tree.visible(), ["f1", "c1"], "what was in sight stays");
    assert_eq!(tab.docs, ["t1", "f1", "s1"]);
    assert!(tab.all.contains(&"s1".to_string()));
    assert_eq!(
        arranged.tabs[1], before.tabs[1],
        "no other session holds it"
    );

    // Told again, it is put once.
    assert_eq!(
        put(&mut arranged, "t9", Some(1)),
        Some(1),
        "its number, the pane gone"
    );
    assert_eq!(arranged.tabs[0].tree.stacked(), ["t1", "f1", "s1"]);

    take(&mut arranged);
    assert_eq!(arranged, before);
    assert_eq!(
        put(&mut arranged, "t9", Some(7)),
        None,
        "a session gone holds nothing"
    );
}
