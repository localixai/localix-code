# localixd-sdk

The Rust client of [localixd](../README.md), for an application that runs coding agents through it.
It speaks ACP v2 and the daemon's `_ai.localix/*` extension, with every type and method written at
build time from the daemon's own schemas ([flowapi](https://github.com/localixai/flowapi)). The
TypeScript client is [beside it](../sdk/README.md); both are held to the same schemas and the same
daemon.

```toml
[dependencies]
localixd-sdk = { git = "https://github.com/localixai/localix-code", tag = "localixd-v<version>" }
```

Its version is the daemon's. It needs tokio, and Rust 1.91.

## A conversation

```rust,no_run
use localixd_sdk::protocol::types::{ClientCapabilities, ContentBlock, Implementation, TextContent};
use localixd_sdk::{Chat, Localixd, Outcome, Place, Who};

async fn ask(folder: &str) -> Result<(), Box<dyn std::error::Error>> {
    let us = Implementation::new("my-app".to_owned(), "1.0.0".to_owned());
    let command = localixd_sdk::command().await?;
    let mut daemon = Localixd::start(command, us, ClientCapabilities::new()).await?;
    let on = &mut daemon.connection;

    let mut chat = Chat::begin(on, &Place::new(folder), &Who::default(), "Morning check").await?;
    let says = TextContent::new("What changed since yesterday?".to_owned());
    chat.say(on, vec![ContentBlock::Text(says)], "2026-12-23").await?;
    match chat.outcome(on).await? {
        Outcome::Said(answer) => println!("{answer}"),
        Outcome::Asks(question) => println!("it waits for a person: {question}"),
        Outcome::Stopped => println!("somebody stopped it"),
        Outcome::BrokeOff(why) => println!("it broke off: {why}"),
    }
    Ok(())
}
```

- `command` finds localixd on the person's own PATH, then where its installer puts it, and gives
  `localixd acp`, which joins the daemon that runs or starts one. `find` has the parts, with no
  async runtime.
- `Chat::begin` begins a conversation and `Chat::resume` goes on with one by its id, in another run
  of the application too. `chat.who()` is the agent that answers with what the person chose of it: a
  text to keep, and to begin the next one with.
- `Place::with_tools` gives the agent a program that serves MCP on its standard streams.
- A message is taken once under one key, however often it is sent.
- `outcome` is of the turn that answers what was said, not of another's in the same conversation. It
  is what the agent said last, or the question it asks. The question stays open: a client that shows
  conversations answers it.
- Nothing has a time limit. Set your own around a wait; a wait on `heard`, `quiet` or `outcome` may
  be dropped and called again.

## One question

With the feature `ask`, a question of the application's own (a text put right, a commit's message) is
answered with no chat made of it: no list shows it and no other client is told of it.

```rust,ignore
let model = localixd_sdk::last_model(on).await?;
let question = Question { folder, model, briefly: true, text: "A title for this: …".into(), ..Question::default() };
let title = localixd_sdk::ask(on, question, |told| println!("{told:?}")).await?;
```

- The agent only answers: it is put in the calmest mode it has, one with none that does nothing unasked
  is not asked, and a tool or a permission it reaches for ends the question.
- With `looks` it may look the answer up first in its folder, by what its calmest mode lets it without
  leave, and `hear` is told what it does. What it asks leave for is refused.
- `pictures` go before the text. `projects` lists the folders the person has open. `models` lists what there is to ask.
- `Talk` is a session asked one question after another: begun ahead, its first answer waits for the agent
  alone, and the next ones find what was said before. It can be stopped and asked again.
- With `stays` that dialog is there for the next time the application runs: keep `Talk::id`, and `Talk::again`
  goes on with it and gives back what was said. `forget` deletes it. `ask` pays no heed to `stays`.
- `Talk::levels` are how long the agent can be told to think with the model it has, and `thinks` in the
  `Question` chooses one by its id; one the agent does not offer is passed over.
- A `Talk` asks for the calm mode before every question, and refuses what its agent asked in between: an
  agent that was started again since is in a mode of its own.
- `plans` tells how much of each agent's plan is used.
- The question lasts as long as its connection, which is its own. Drop it to give the question up, and
  after the answer.

## Anything else

`Connection` has the whole protocol: `request` takes a method the daemon has, and gives that
method's result; `heard` gives what the daemon asks and tells in between, in order.

As it is taken the crate has the eight methods a conversation takes, so that a small program
stays small: they are 0.7 MB of a program built for size. The feature `all` has every method of ACP
and of the extension (`connection.request::<agent::AiLocalixMachineInfo>(&None)`). With
`default-features = false` it is `find` alone and depends on nothing.

`Connection::over` takes any pair of streams. `handshake` and `protocol` do no I/O at all, for an
application with a transport of its own.

## Changing it

The protocol is not written here: change the daemon's schemas, and both clients follow. From
`localixd/`:

```sh
scripts/check --only sdk-rust   # lints and tests, with the daemon and an agent of its test kit
```

`tests/protocol.rs` holds the version, the protocol's number and the oldest daemon to the daemon's
source and the TypeScript SDK; `tests/traces.rs` reads the daemon's recorded conversations;
`tests/live.rs` holds conversations with the daemon itself.
