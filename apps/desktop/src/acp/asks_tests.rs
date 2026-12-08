//! Tests of the page's own asks: read only from an object whose own `llx` field names one, a
//! place held to what a line and a column can be, and paths found from where they were asked.

use super::*;
use crate::kind::ChangeScope;

#[test]
fn only_an_object_with_its_own_llx_field_is_an_ask() {
    let open = r#"{"llx":"open","path":"src/a.rs","line":3,"col":0}"#;
    assert_eq!(
        read(open),
        Some(Ask::Open {
            path: "src/a.rs".into(),
            line: Some(3),
            col: None
        })
    );
    let exists = r#"{"llx":"exists","id":2,"paths":["a",1,"b"],"base":"/p"}"#;
    assert_eq!(
        read(exists),
        Some(Ask::Exists {
            id: 2.into(),
            paths: vec!["a".into(), "b".into()],
            base: Some("/p".into())
        })
    );
    assert_eq!(
        read(r#"{"llx":"open"}"#),
        Some(Ask::Other("open with no path".into()))
    );
    assert_eq!(read(r#"{"llx":7}"#), Some(Ask::Other("7".into())));
    // A message for localixd that carries the word deeper in is one for localixd.
    assert_eq!(
        read(r#"{"jsonrpc":"2.0","method":"x","params":{"llx":"open"}}"#),
        None
    );
    assert_eq!(read("\"relink\""), None);
    assert_eq!(read("{not json \"llx\""), None);
}

#[test]
fn a_path_is_found_from_the_base_asked_else_from_the_project() {
    let dir = std::env::temp_dir().join(format!("localix-code-asks-{}", std::process::id()));
    std::fs::create_dir_all(dir.join("in")).unwrap();
    std::fs::write(dir.join("in/x.md"), "").unwrap();
    let real = dir.canonicalize().unwrap();
    let base = real.join("in").display().to_string();
    let asked = ["x.md".to_string(), "in/x.md".into(), String::new()];
    let from_base = hits(&asked, &dir, Some(&base));
    assert_eq!(from_base["x.md"]["kind"], "file");
    assert_eq!(from_base["in/x.md"], Value::Null);
    assert_eq!(from_base[""], Value::Null);
    // A base that is no whole path is not one: the project's folder is.
    let from_project = hits(&asked, &dir, Some("in"));
    assert_eq!(from_project["x.md"], Value::Null);
    assert_eq!(
        from_project["in/x.md"]["path"],
        real.join("in/x.md").display().to_string()
    );
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_source_is_asked_for_by_the_chips_own_reference() {
    // The chip's reference as every host reads it (`ContextRef`): what the window does not
    // read of it (the folder, the label) is left.
    assert_eq!(
        read(r#"{"llx":"context","id":4,"ref":{"kind":"changes","folder":"/p","scope":"staged"}}"#),
        Some(Ask::Context {
            id: 4.into(),
            source: Ok(Source::Changes {
                scope: ChangeScope::Staged
            }),
        })
    );
    assert_eq!(
        read(
            r#"{"llx":"context","id":5,"ref":{"kind":"commit","folder":"/p","hash":"0123abc","label":"x"}}"#
        ),
        Some(Ask::Context {
            id: 5.into(),
            source: Ok(Source::Commit {
                hash: "0123abc".into()
            }),
        })
    );
    // What the window does not read is still answered, with why: a kind it has no reader for,
    // a commit with no name.
    for unread in [
        r#"{"llx":"context","id":6,"ref":{"kind":"commit","folder":"/p","label":"x"}}"#,
        r#"{"llx":"context","id":7,"ref":{"kind":"problems","path":null}}"#,
        r#"{"llx":"context","id":8}"#,
    ] {
        let Some(Ask::Context {
            source: Err(why), ..
        }) = read(unread)
        else {
            panic!("{unread} is an ask answered with an error");
        };
        assert!(why.contains("reads no"), "{why}");
    }
    assert_eq!(
        read(r#"{"llx":"show","what":"git"}"#),
        Some(Ask::Show(Shown::Git))
    );
    assert_eq!(
        read(r#"{"llx":"show","what":"terminal"}"#),
        Some(Ask::Show(Shown::Terminal))
    );
    assert_eq!(
        read(r#"{"llx":"show","what":"web"}"#),
        Some(Ask::Other("show \"web\"".into()))
    );
}

#[test]
fn a_branch_switch_from_the_chips_is_an_ask_of_the_projects_git() {
    // Only a switch or a new branch: what the branch chip's menu offers.
    assert_eq!(
        read(r#"{"llx":"git","op":{"op":"checkout","branch":"fix-tree"}}"#),
        Some(Ask::Git(r#"{"branch":"fix-tree","op":"checkout"}"#.into()))
    );
    assert_eq!(
        read(r#"{"llx":"git","op":{"op":"new-branch"}}"#),
        Some(Ask::Git(r#"{"op":"new-branch"}"#.into()))
    );
    assert_eq!(
        read(r#"{"llx":"git","op":{"op":"discard-all"}}"#),
        Some(Ask::Other("git discard-all".into()))
    );
}

#[test]
fn a_gathered_source_is_answered_by_the_id_it_was_asked_by() {
    let gathered = Gathered {
        text: "diff".into(),
        truncated: true,
    };
    assert_eq!(
        gathered_said(&7.into(), Ok(gathered)),
        serde_json::json!({"id": 7, "text": "diff", "truncated": true})
    );
    assert_eq!(
        gathered_said(&"a".into(), Err("no terminal".into())),
        serde_json::json!({"id": "a", "error": "no terminal"})
    );
}

#[test]
fn the_chat_a_tab_shows_is_kept_and_a_new_one_keeps_none() {
    assert_eq!(
        read(r#"{"llx":"keep","session":"s-1"}"#),
        Some(Ask::Keep(Some("s-1".into())))
    );
    assert_eq!(
        read(r#"{"llx":"keep","session":null}"#),
        Some(Ask::Keep(None))
    );
    assert_eq!(
        read(r#"{"llx":"keep","session":""}"#),
        Some(Ask::Other("keep \"\"".into()))
    );
    assert_eq!(
        read(r#"{"llx":"keep","session":7}"#),
        Some(Ask::Other("keep 7".into()))
    );
}

#[test]
fn text_the_person_copies_is_an_ask_of_the_pasteboard() {
    assert_eq!(
        read(r#"{"llx":"copy","text":"bun test"}"#),
        Some(Ask::Copy("bun test".into()))
    );
    assert_eq!(
        read(r#"{"llx":"copy","text":""}"#),
        Some(Ask::Other("copy with no text".into()))
    );
    assert_eq!(
        read(r#"{"llx":"copy"}"#),
        Some(Ask::Other("copy with no text".into()))
    );
}

#[test]
fn a_turns_changes_are_an_ask_to_compare_with_their_title_and_files() {
    let asked = json!({"llx": "compare", "title": "2 files changed", "files": [
        {"path": "/w/a.ts", "patch": "@@ -1 +1 @@\n-a\n+b", "added": 1, "removed": 1}
    ]});
    let Some(Ask::Compare(changes)) = read(&asked.to_string()) else {
        panic!("not a comparison");
    };
    assert_eq!(changes["title"], "2 files changed");
    assert_eq!(changes["files"][0]["path"], "/w/a.ts");
    for wrong in [
        json!({"llx": "compare", "files": []}),
        json!({"llx": "compare", "title": "x"}),
    ] {
        assert!(
            matches!(read(&wrong.to_string()), Some(Ask::Other(_))),
            "{wrong}"
        );
    }
}

#[test]
fn a_page_flag_is_an_ask_kept_for_the_app() {
    assert_eq!(
        read(r#"{"llx":"flag","key":"welcome-seen","value":true}"#),
        Some(Ask::Flag {
            key: "welcome-seen".into(),
            value: true
        })
    );
    assert_eq!(
        read(r#"{"llx":"flag","key":"welcome-seen"}"#),
        Some(Ask::Other("flag with no key or value".into()))
    );
}
