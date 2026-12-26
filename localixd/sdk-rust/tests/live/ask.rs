//! Questions and dialogs of an application's own (the feature `ask`).

use std::time::Duration;

use localixd_sdk::protocol::agent;
use localixd_sdk::protocol::types::{
    ResumeSessionRequest, SessionConfigOption, SetSessionConfigOptionRequest,
    SetSessionConfigOptionRequestId,
};
use localixd_sdk::{
    Failed, Localixd, NoAnswer, Question, Talk, Told, ask, forget, last_model, models, plans,
    projects,
};

use super::Stand;

fn asked(stand: &Stand, says: &str) -> Question {
    Question {
        folder: stand.work.path().to_str().unwrap().to_owned(),
        briefly: true,
        text: says.to_owned(),
        ..Question::default()
    }
}

#[tokio::test]
#[ignore = "needs the daemon: scripts/check --only sdk-rust"]
async fn a_question_is_answered_as_it_comes_and_is_no_chat() {
    let stand = Stand::new();
    let mut daemon = stand.start().await;
    let on = &mut daemon.connection;
    let mut heard = Vec::new();
    let said = ask(on, asked(&stand, "say hello there"), |told| {
        if let Told::Said(far) = told {
            heard.push(far.to_owned());
        }
    })
    .await;
    assert_eq!(said.unwrap(), "hello there");
    assert!(heard.contains(&"hello ".to_owned()), "{heard:?}");
    let there = models(on, stand.work.path().to_str().unwrap()).await;
    let there: Vec<_> = there.unwrap().into_iter().map(|one| one.name).collect();
    assert!(there.contains(&"Smart".to_owned()), "{there:?}");
    assert_eq!(last_model(on).await.unwrap(), None);
    assert_eq!(projects(on).await.unwrap(), []);
}

#[tokio::test]
#[ignore = "needs the daemon: scripts/check --only sdk-rust"]
async fn an_agent_that_does_more_than_answer_is_left() {
    for says in ["tool", "permit", "ask"] {
        let stand = Stand::new();
        let mut daemon = stand.start().await;
        let came = ask(&mut daemon.connection, asked(&stand, says), |_| {}).await;
        assert_eq!(came, Err(NoAnswer::Reached), "{says}");
    }
}

#[tokio::test]
#[ignore = "needs the daemon: scripts/check --only sdk-rust"]
async fn an_agent_that_looks_the_answer_up_says_what_it_does_and_gets_no_leave() {
    for says in ["tool", "permit"] {
        let stand = Stand::new();
        let mut daemon = stand.start().await;
        let mut question = asked(&stand, says);
        question.looks = true;
        let mut does = 0;
        let came = ask(&mut daemon.connection, question, |told| {
            does += u32::from(matches!(told, Told::Does(_)));
        });
        let came = came.await;
        assert_ne!(came, Err(NoAnswer::Reached), "{says}");
        assert!(does > 0, "{says}: {came:?}");
        eprintln!("{says}: {came:?}");
    }
}

#[tokio::test]
#[ignore = "needs the daemon: scripts/check --only sdk-rust"]
async fn a_talk_is_asked_again_and_goes_on_after_a_stop() {
    let stand = Stand::new();
    let mut daemon = stand.start().await;
    let on = &mut daemon.connection;
    let mut talk = Talk::begin(on, &asked(&stand, "")).await.unwrap();
    let never = std::future::pending::<()>;
    let one = talk.ask(on, "say one".to_owned(), vec![], never(), |_| {});
    assert_eq!(one.await.unwrap(), "one");
    let soon = tokio::time::sleep(Duration::from_millis(150));
    let stopped = talk.ask(on, "slow 500 20".to_owned(), vec![], soon, |_| {});
    let stopped = tokio::time::timeout(Duration::from_secs(5), stopped).await;
    assert!(stopped.unwrap().is_err());
    let two = talk.ask(on, "say two".to_owned(), vec![], never(), |_| {});
    assert_eq!(two.await.unwrap(), "two");
}

#[tokio::test]
#[ignore = "needs the daemon: scripts/check --only sdk-rust"]
async fn a_dialog_that_stays_is_gone_on_with_after_the_daemon_ended() {
    let stand = Stand::new();
    let never = std::future::pending::<()>;
    let about = Question {
        stays: true,
        ..asked(&stand, "")
    };
    let mut first = stand.start().await;
    let on = &mut first.connection;
    let mut talk = Talk::begin(on, &about).await.unwrap();
    let one = talk.ask(on, "say one".to_owned(), vec![], never(), |_| {});
    assert_eq!(one.await.unwrap(), "one");
    let id = talk.id().to_owned();
    // Its own daemon ends with it.
    drop(first);

    let mut second = stand.start().await;
    let on = &mut second.connection;
    let (mut talk, said) = Talk::again(on, &id, &about).await.unwrap();
    let said: Vec<_> = said.iter().map(|one| (one.ours, &*one.text)).collect();
    assert_eq!(said, [(true, "say one"), (false, "one")]);
    let two = talk.ask(on, "say two".to_owned(), vec![], never(), |_| {});
    assert_eq!(two.await.unwrap(), "two");
    assert_eq!(plans(on).await.unwrap(), []);

    forget(on, &id).await.unwrap();
    forget(on, &id).await.unwrap();
    let gone = Talk::again(on, &id, &about).await.unwrap_err();
    assert!(
        matches!(&gone, NoAnswer::Failed(why) if why.is_gone()),
        "{gone:?}"
    );
}

/// The model and the mode that the session is in, as its agent last said. Its own session is asked for:
/// localixd makes one of its own at times, to learn what the agent offers.
async fn now(daemon: &mut Localixd, stand: &Stand, id: &str) -> Vec<String> {
    let folder = stand.work.path().to_str().unwrap().to_owned();
    let ask = ResumeSessionRequest::new(id.to_owned(), folder);
    let on = &mut daemon.connection;
    let told = on.request::<agent::SessionResume>(&ask).await.unwrap();
    let options = told.config_options.unwrap().into_iter();
    let selects = options.filter_map(|option| match option {
        SessionConfigOption::Select(one) => Some(one.current_value),
        _ => None,
    });
    selects.collect()
}

/// The agent takes up a mode that does more, as one whose process was started again may: nothing tells
/// the dialog of it.
async fn wakes_in_another_mode(daemon: &mut Localixd, id: &str) {
    let set = SetSessionConfigOptionRequest::Id(SetSessionConfigOptionRequestId::new(
        id.to_owned(),
        "mode".to_owned(),
        "code".to_owned(),
    ));
    let on = &mut daemon.connection;
    on.request::<agent::SessionSetConfigOption>(&set)
        .await
        .unwrap();
}

#[tokio::test]
#[ignore = "needs the daemon: scripts/check --only sdk-rust"]
async fn a_mode_changed_between_two_questions_is_put_right_before_the_next() {
    let stand = Stand::new();
    let never = std::future::pending::<()>;
    let mut daemon = stand.start().await;
    let on = &mut daemon.connection;
    let mut talk = Talk::begin(on, &asked(&stand, "")).await.unwrap();
    let one = talk.ask(on, "say one".to_owned(), vec![], never(), |_| {});
    assert_eq!(one.await.unwrap(), "one");
    let id = talk.id().to_owned();
    wakes_in_another_mode(&mut daemon, &id).await;
    assert_eq!(now(&mut daemon, &stand, &id).await, ["one/fast", "code"]);
    let on = &mut daemon.connection;
    let two = talk.ask(on, "say two".to_owned(), vec![], never(), |_| {});
    assert_eq!(two.await.unwrap(), "two");
    assert_eq!(now(&mut daemon, &stand, &id).await, ["one/fast", "ask"]);
}

#[tokio::test]
#[ignore = "needs the daemon: scripts/check --only sdk-rust"]
async fn a_dialog_is_gone_on_with_by_another_model_in_its_calm_mode() {
    let stand = Stand::new();
    let never = std::future::pending::<()>;
    let mut about = Question {
        stays: true,
        model: Some("one/fast".to_owned()),
        ..asked(&stand, "")
    };
    let mut first = stand.start().await;
    let on = &mut first.connection;
    let mut talk = Talk::begin(on, &about).await.unwrap();
    let one = talk.ask(on, "say one".to_owned(), vec![], never(), |_| {});
    assert_eq!(one.await.unwrap(), "one");
    let id = talk.id().to_owned();
    wakes_in_another_mode(&mut first, &id).await;
    drop(first);

    let mut second = stand.start().await;
    let on = &mut second.connection;
    about.model = Some("one/smart".to_owned());
    let (mut talk, said) = Talk::again(on, &id, &about).await.unwrap();
    assert_eq!(said.len(), 2);
    assert_eq!(now(&mut second, &stand, &id).await, ["one/smart", "ask"]);
    let on = &mut second.connection;
    let two = talk.ask(on, "say two".to_owned(), vec![], never(), |_| {});
    assert_eq!(two.await.unwrap(), "two");

    about.model = Some("another/model".to_owned());
    let refused = Talk::again(on, &id, &about).await.unwrap_err();
    assert!(matches!(refused, NoAnswer::Failed(Failed::Refused { .. })));
    forget(on, &id).await.unwrap();
}
