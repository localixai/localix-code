//! The SDK against the daemon itself and an agent of its test kit, each a real process with a home
//! of its own. `scripts/check --only sdk-rust` builds both and runs these:
//! `LOCALIXD_SDK_BIN` is the folder they are in.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken stand is the test's failure"
)]

use std::path::PathBuf;
use std::time::Duration;

use localixd_sdk::handshake::Speaker;
use localixd_sdk::protocol::types::{
    ClientCapabilities, ContentBlock, ElicitationCapabilities, ElicitationFormCapabilities,
    ElicitationUrlCapabilities, Implementation, TextContent,
};
use localixd_sdk::{Chat, ConnectError, Failed, Localixd, Outcome, Place, Who};
#[cfg(feature = "ask")]
use localixd_sdk::{
    NoAnswer, Question, Talk, Told, ask, forget, last_model, models, plans, projects,
};
use tokio::process::Command;

struct Stand {
    home: tempfile::TempDir,
    /// Where the agent works: never a folder of the daemon's own.
    work: tempfile::TempDir,
    bins: PathBuf,
}

impl Stand {
    fn new() -> Self {
        let bins = std::env::var_os("LOCALIXD_SDK_BIN").expect("LOCALIXD_SDK_BIN");
        let home = tempfile::tempdir().unwrap();
        let bins = PathBuf::from(bins);
        let agent = bins.join("fake-agent");
        let state = home.path().join("agent.json");
        let harness = format!(
            "default = \"one\"\n\n[[harness]]\nid = \"one\"\nname = \"One\"\nargv = [{agent:?}]\n\
             env = {{ FAKE_AGENT_STATE = {state:?} }}\n"
        );
        std::fs::write(home.path().join("harnesses.toml"), harness).unwrap();
        let none = "[harnesses]\nadapters = false\n";
        std::fs::write(home.path().join("daemon.toml"), none).unwrap();
        let work = tempfile::tempdir().unwrap();
        Self { home, work, bins }
    }

    fn command(&self) -> Command {
        let mut command = Command::new(self.bins.join("localixd"));
        command.args(["acp", "--embedded"]);
        command.env("LOCALIXD_HOME", self.home.path());
        command
    }

    async fn start(&self) -> Localixd {
        let mut can = ClientCapabilities::new();
        let mut ask = ElicitationCapabilities::new();
        ask.form = Some(Some(ElicitationFormCapabilities::new()));
        ask.url = Some(Some(ElicitationUrlCapabilities::new()));
        can.elicitation = Some(Some(ask));
        let client = Implementation::new("sdk-test".to_owned(), "1".to_owned());
        Localixd::start(self.command(), client, can).await.unwrap()
    }

    fn place(&self) -> Place {
        Place::new(self.work.path())
    }
}

fn anyone() -> Who {
    Who::default()
}

fn text(text: &str) -> Vec<ContentBlock> {
    vec![ContentBlock::Text(TextContent::new(text.to_owned()))]
}

/// What comes of the turn, in time.
async fn outcome(chat: &mut Chat, daemon: &mut Localixd) -> Result<Outcome, Failed> {
    let came = chat.outcome(&mut daemon.connection);
    let came = tokio::time::timeout(Duration::from_secs(20), came).await;
    came.unwrap_or_else(|_late| panic!("nothing came of it; asked: {:?}", chat.question()))
}

/// What comes of saying this into a new conversation.
async fn came_of(says: &str) -> Outcome {
    let stand = Stand::new();
    let mut daemon = stand.start().await;
    let on = &mut daemon.connection;
    let begun = Chat::begin(on, &stand.place(), &anyone(), "A test").await;
    let mut chat = begun.unwrap();
    chat.quiet(on).await.unwrap();
    chat.say(on, text(says), "1").await.unwrap();
    outcome(&mut chat, &mut daemon).await.unwrap()
}

#[tokio::test]
#[ignore = "needs the daemon: scripts/check --only sdk-rust"]
async fn the_daemon_says_who_it_is() {
    let stand = Stand::new();
    let daemon = stand.start().await;
    let said = matches!(daemon.connection.speaker(), Speaker::Localixd(it) if it.version == env!("CARGO_PKG_VERSION"));
    assert!(said, "{:?}", daemon.connection.speaker());
}

#[tokio::test]
#[ignore = "needs the daemon: scripts/check --only sdk-rust"]
async fn an_agent_answers_asks_and_fails() {
    assert_eq!(
        came_of("say hello there").await,
        Outcome::Said("hello there".to_owned())
    );
    assert!(matches!(came_of("permit").await, Outcome::Asks(_)));
    assert!(matches!(came_of("ask").await, Outcome::Asks(_)));
    assert!(matches!(came_of("fail").await, Outcome::BrokeOff(_)));
}

/// This agent is done before the daemon says that it took the message, some of the time.
#[tokio::test]
#[ignore = "needs the daemon: scripts/check --only sdk-rust"]
async fn an_answer_that_comes_at_once_is_heard_every_time() {
    let stand = Stand::new();
    let mut daemon = stand.start().await;
    let on = &mut daemon.connection;
    let mut chat = Chat::begin(on, &stand.place(), &anyone(), "A test")
        .await
        .unwrap();
    for n in 0..100 {
        let (says, key) = (format!("say {n}"), n.to_string());
        let on = &mut daemon.connection;
        chat.say(on, text(&says), &key).await.unwrap();
        let came = outcome(&mut chat, &mut daemon).await;
        assert_eq!(came, Ok(Outcome::Said(key)));
    }
}

#[tokio::test]
#[ignore = "needs the daemon: scripts/check --only sdk-rust"]
async fn a_conversation_is_gone_on_with_by_the_next_connection_and_its_like_begun() {
    let stand = Stand::new();
    let mut daemon = stand.start().await;
    let on = &mut daemon.connection;
    let begun = Chat::begin(on, &stand.place(), &anyone(), "A test").await;
    let mut begun = begun.unwrap();
    begun.say(on, text("say one"), "1").await.unwrap();
    assert_eq!(
        outcome(&mut begun, &mut daemon).await,
        Ok(Outcome::Said("one".to_owned()))
    );
    daemon.ended().await;

    let mut daemon = stand.start().await;
    let on = &mut daemon.connection;
    let mut again = Chat::resume(on, &stand.place(), begun.id()).await.unwrap();
    assert_eq!(again.who(), begun.who());
    assert_eq!(again.who().agent(), Some("one"));
    again.quiet(on).await.unwrap();
    again.say(on, text("say two"), "2").await.unwrap();
    assert_eq!(
        outcome(&mut again, &mut daemon).await,
        Ok(Outcome::Said("two".to_owned()))
    );
    let on = &mut daemon.connection;

    let kept = Who::read(&again.who().to_string()).unwrap();
    let like = Chat::begin(on, &stand.place(), &kept, "Its like")
        .await
        .unwrap();
    assert!(kept.holds_in(like.who()));
    assert_ne!(like.id(), again.id());

    let gone = Chat::resume(on, &stand.place(), "nobody")
        .await
        .unwrap_err();
    assert!(gone.is_gone(), "{gone}");
}

#[tokio::test]
#[ignore = "needs the daemon: scripts/check --only sdk-rust"]
async fn a_program_that_does_not_start_says_why() {
    let stand = Stand::new();
    let client = || Implementation::new("sdk-test".to_owned(), "1".to_owned());
    let mut wrong = stand.command();
    wrong.arg("--no-such-flag");
    let why = Localixd::start(wrong, client(), ClientCapabilities::new()).await;
    let Err(ConnectError::NotStarted(why)) = why else {
        panic!("{why:?}")
    };
    assert!(why.contains("--no-such-flag"), "{why}");
    let none = Command::new(stand.home.path().join("none"));
    let why = Localixd::start(none, client(), ClientCapabilities::new()).await;
    assert!(matches!(why, Err(ConnectError::NotStarted(_))));

    let mut daemon = stand.start().await;
    let mut chat = Chat::begin(&mut daemon.connection, &stand.place(), &anyone(), "A test")
        .await
        .unwrap();
    let on = &mut daemon.connection;
    // The agent went, before it took the message or after, and the daemon did not.
    match chat.say(on, text("crash"), "1").await {
        Err(why) => assert!(matches!(why, Failed::Refused { .. }), "{why}"),
        Ok(()) => assert!(matches!(
            outcome(&mut chat, &mut daemon).await,
            Ok(Outcome::BrokeOff(_)) | Err(Failed::Closed)
        )),
    }
    let on = &mut daemon.connection;
    // The agent may not be up again yet; the daemon answers.
    let another = Chat::begin(on, &stand.place(), &anyone(), "Another").await;
    assert!(!matches!(another, Err(Failed::Closed)), "{another:?}");
}

#[cfg(feature = "ask")]
fn asked(stand: &Stand, says: &str) -> Question {
    Question {
        folder: stand.work.path().to_str().unwrap().to_owned(),
        briefly: true,
        text: says.to_owned(),
        ..Question::default()
    }
}

#[cfg(feature = "ask")]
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

#[cfg(feature = "ask")]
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

#[cfg(feature = "ask")]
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

#[cfg(feature = "ask")]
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

#[cfg(feature = "ask")]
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
