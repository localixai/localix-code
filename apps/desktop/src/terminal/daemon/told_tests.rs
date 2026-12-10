//! Tests of what the daemon tells of a terminal, read from its notifications.

use std::path::PathBuf;

use serde_json::json;

use super::{Front, Step, Told, read};

fn told(method: &str, params: serde_json::Value) -> Told {
    let (id, told) = read(&format!("_ai.localix/terminals/{method}"), params)
        .unwrap()
        .unwrap();
    assert_eq!(id, "t-1");
    told
}

#[test]
fn each_notification_is_read_into_what_it_tells() {
    let id = "t-1";
    assert_eq!(
        told("title", json!({"terminalId": id, "title": "vim"})),
        Told::Title("vim".into())
    );
    assert_eq!(
        told("folder", json!({"terminalId": id, "folder": "/tmp"})),
        Told::Folder(Some(PathBuf::from("/tmp")))
    );
    assert_eq!(told("bell", json!({"terminalId": id})), Told::Bell);
    assert_eq!(
        told(
            "notice",
            json!({"terminalId": id, "title": "Build", "body": "done"})
        ),
        Told::Notice {
            title: Some("Build".into()),
            body: "done".into()
        }
    );
    assert_eq!(
        told("clipboard", json!({"terminalId": id, "text": "copied"})),
        Told::Clipboard("copied".into())
    );
    assert_eq!(
        told("secret", json!({"terminalId": id, "reading": true})),
        Told::Secret(true)
    );
    let front =
        json!({"terminalId": id, "foreground": {"pid": 42, "argv": ["vim", "a"], "cwd": "/w"}});
    assert_eq!(
        told("foreground", front),
        Told::Foreground(Front {
            pid: 42,
            argv: vec!["vim".into(), "a".into()],
            cwd: Some(PathBuf::from("/w")),
        })
    );
}

#[test]
fn the_shells_steps_are_read_with_the_exit_a_command_ended_with() {
    let step = |step: &str, exit: serde_json::Value| {
        told(
            "step",
            json!({"terminalId": "t-1", "step": step, "exit": exit}),
        )
    };
    assert_eq!(step("prompt", json!(null)), Told::Step(Step::Prompt));
    assert_eq!(
        step("commandStarted", json!(null)),
        Told::Step(Step::Started)
    );
    assert_eq!(
        step("commandEnded", json!(2)),
        Told::Step(Step::Ended(Some(2)))
    );
    assert_eq!(
        step("commandEnded", json!(null)),
        Told::Step(Step::Ended(None))
    );
}

#[test]
fn a_step_it_does_not_know_is_an_error_and_another_method_is_none_of_its() {
    let unknown = json!({"terminalId": "t-1", "step": "commandPaused"});
    assert!(
        read("_ai.localix/terminals/step", unknown)
            .unwrap()
            .is_err()
    );
    assert!(read("_ai.localix/terminals/frame", json!({})).is_none());
}
