//! Tests of `told`: what a program tells its terminal beyond the screen is heard in order, as
//! plain bounded words: its title, its folder, a note for the person, its status (and the
//! terminal answers a program that asks whether it reads them), a reset; at most `SAID_MOST`
//! kept, the latest title, folder, bell and copy once each.

use super::super::Core;
use crate::frame::{Needs, Notice, SAID_MOST, Said, Status, StatusState, Step, WORDS_MOST};
use localixd_contracts::time::Now;

fn core() -> Core {
    match Core::new(5, 40) {
        Ok(core) => core,
        Err(why) => panic!("a core: {why}"),
    }
}

fn base64(text: &str) -> String {
    localixd_contracts::wire::base64::encode(text.as_bytes())
}

#[test]
fn a_title_and_a_folder_are_heard_the_latest_once() {
    let mut core = core();
    core.feed(b"\x1b]0;one\x07\x1b]2;two\x1b\\", Now::default());
    core.feed(b"\x1b]7;file://box/home/ana/shop%20one\x07", Now::default());
    let said = core.said();
    assert_eq!(
        said,
        [
            Said::Title("two".to_owned()),
            Said::Cwd("file://box/home/ana/shop%20one".to_owned()),
        ]
    );
    assert_eq!(core.said(), Vec::new(), "taken once");
    core.feed(b"\x1b]2;  tab  \x07", Now::default());
    assert_eq!(core.said(), [Said::Title("tab".to_owned())], "plain");
}

#[test]
fn a_note_is_heard_from_either_sequence_and_a_progress_report_is_not_one() {
    let mut core = core();
    core.feed(b"\x1b]9;Build failed\x07", Now::default());
    core.feed(b"\x1b]777;notify;Agent;It is done\x07", Now::default());
    core.feed(b"\x1b]9;4;1;50\x07", Now::default());
    let note = |title: &str, body: &str| {
        Said::Notice(Notice {
            title: title.to_owned(),
            body: body.to_owned(),
        })
    };
    assert_eq!(
        core.said(),
        [note("", "Build failed"), note("Agent", "It is done")]
    );
}

#[test]
fn a_status_is_heard_as_reported_and_the_question_answered() {
    let mut core = core();
    core.feed(b"\x1b]7501;?\x1b\\", Now::default());
    let answer = String::from_utf8(core.replies()).unwrap_or_default();
    assert!(answer.starts_with("\x1b]7501;?:states="), "{answer:?}");
    let blocked = format!(
        "\x1b]7501;state=blocked:kind=permission:app=tf:msg={}\x1b\\",
        base64("Apply?")
    );
    core.feed(blocked.as_bytes(), Now::default());
    core.feed(
        b"\x1b]7501;id=a/b:state=working:progress=40\x1b\\",
        Now::default(),
    );
    core.feed(b"\x1b]7501;state=clear\x1b\\", Now::default());
    let said = core.said();
    assert_eq!(
        said,
        [
            Said::Status(Status {
                state: StatusState::Blocked,
                needs: Some(Needs::Permission),
                app: "tf".to_owned(),
                message: "Apply?".to_owned(),
                ..Status::default()
            }),
            Said::Status(Status {
                id: "a/b".to_owned(),
                state: StatusState::Working,
                progress: Some(40),
                ..Status::default()
            }),
            Said::Status(Status {
                state: StatusState::Clear,
                ..Status::default()
            }),
        ]
    );
}

#[test]
fn a_reset_is_heard_after_the_statuses_it_clears() {
    let mut core = core();
    core.feed(b"\x1b]7501;state=working\x1b\\\x1b]2;t\x07", Now::default());
    let _ = core.said();
    core.feed(b"\x1bc", Now::default());
    let said = core.said();
    assert_eq!(said.last(), Some(&Said::Reset), "{said:?}");
}

#[test]
fn what_is_heard_is_bounded() {
    let mut core = core();
    let long = format!("\x1b]2;{}\x07", "x".repeat(WORDS_MOST + 10));
    core.feed(long.as_bytes(), Now::default());
    let said = core.said();
    let Some(Said::Title(title)) = said.last() else {
        panic!("a title: {said:?}")
    };
    assert_eq!(title.chars().count(), WORDS_MOST);
    let many = "\x1b]133;A\x07".repeat(SAID_MOST * 3);
    core.feed(many.as_bytes(), Now::default());
    core.feed(b"\x1b]2;last\x07", Now::default());
    let said = core.said();
    assert_eq!(said.len(), SAID_MOST);
    assert!(said.iter().all(|said| *said == Said::Step(Step::Prompt)));
    core.feed(b"\x1b]2;then\x07", Now::default());
    assert_eq!(core.said(), [Said::Title("then".to_owned())], "room again");
}
