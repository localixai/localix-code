//! One question of an application's own to an agent (a text put right, a commit's message): a system
//! session (`ai.localix/kind`), listed and told to nobody, which ends with its connection. The question
//! may carry text from anywhere, so the agent only answers: it is put in a mode that does nothing
//! unasked, one that has no such mode is not asked at all, no leave is given, and a tool it reaches for
//! ends the question. The same as `ask` of the TypeScript SDK.

use std::collections::BTreeMap;
use std::fmt;

use tokio::io::{AsyncRead, AsyncWrite};

use crate::connection::{Connection, Heard};
use crate::failed::Failed;
use crate::protocol::client::Notification;
use crate::protocol::types::{
    ContentBlock, HarnessPick, ImageContent, InitialSessionConfigOption,
    InitialSessionConfigOptionId, NewSessionRequest, NewSessionResponse, PromptRequest,
    SessionConfigOption, SessionConfigOptionSelect, SessionConfigSelectOptions, SessionUpdate,
    SetSessionConfigOptionRequest, SetSessionConfigOptionRequestId, TextContent,
};
use crate::protocol::{agent, meta, meta::Key as _};
use crate::turn::{Outcome, Turn};

/// The modes that do nothing unasked, as agents name them, the one that does least first.
const CALM: [&str; 4] = ["read-only", "ask", "default", "plan"];
/// Where an agent says how long it thinks, each by its own name.
const THOUGHT: [&str; 3] = ["reasoning_effort", "thought_level", "effort"];
/// Under this name the person's clients keep the models chosen last, the last first.
const RECENT: &str = "models.recent";

/// A picture the question is about.
#[derive(Clone, Debug)]
pub struct Picture {
    /// Its type, `image/jpeg` for one.
    pub kind: String,
    /// Its bytes in base64.
    pub data: String,
}

/// What is asked, and of whom.
#[derive(Clone, Debug, Default)]
pub struct Question {
    /// The folder the agent is asked in: an empty one, unless the question is about its files.
    pub folder: String,
    /// The model, as [`models`] and [`last_model`] name one; none, the default agent with its own.
    pub model: Option<String>,
    /// The agent is to think little, where it says how long it does.
    pub briefly: bool,
    /// What the text is about, put before it.
    pub pictures: Vec<Picture>,
    /// The question.
    pub text: String,
}

/// A model that can be asked.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Model {
    /// What it is asked by.
    pub id: String,
    /// What a person knows it by.
    pub name: String,
    /// Whose it is: the agent's name, where the models are told apart by it.
    pub of: Option<String>,
}

/// Why there is no answer.
#[derive(Clone, Debug, PartialEq)]
pub enum NoAnswer {
    /// The daemon is from before such questions: a newer one is to be installed, or started.
    OlderDaemon,
    /// The agent has no mode in which it only answers.
    NoCalmMode,
    /// The agent tried to do more than answer.
    Reached,
    /// The turn is over with nothing said, or broke off: why.
    Nothing(String),
    /// Something asked of localixd came to nothing.
    Failed(Failed),
}

impl fmt::Display for NoAnswer {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::OlderDaemon => {
                f.write_str("The localixd that runs is too old: update it, or restart it")
            }
            Self::NoCalmMode => f.write_str("This agent has no mode in which it only answers"),
            Self::Reached => f.write_str("The agent tried to do more than answer"),
            Self::Nothing(why) => f.write_str(why),
            Self::Failed(why) => why.fmt(f),
        }
    }
}

impl std::error::Error for NoAnswer {}

impl From<Failed> for NoAnswer {
    fn from(why: Failed) -> Self {
        Self::Failed(why)
    }
}

/// The model the person chose last in any client, `None` where they chose none yet.
///
/// # Errors
///
/// When localixd does not say.
pub async fn last_model<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
    on: &mut Connection<R, W>,
) -> Result<Option<String>, Failed> {
    let kept = on.request::<agent::AiLocalixPrefsGet>(&None).await?;
    let recent = kept.prefs.get(RECENT).and_then(|recent| recent.as_array());
    let last = recent.and_then(|recent| recent.first()?.as_str());
    Ok(last.map(str::to_owned))
}

/// The models there are to ask, of every agent that says its own.
///
/// # Errors
///
/// When localixd says none: the default agent is not signed in, for one.
pub async fn models<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
    on: &mut Connection<R, W>,
    folder: &str,
) -> Result<Vec<Model>, NoAnswer> {
    let question = Question {
        folder: folder.to_owned(),
        ..Question::default()
    };
    let made = begun(on, &question).await?;
    let options = made.config_options.unwrap_or_default();
    let Some(select) = select(&options, "model") else {
        return Ok(Vec::new());
    };
    let named = |of: Option<&str>, value: &str, name: &str| Model {
        id: value.to_owned(),
        name: name.to_owned(),
        of: of.map(str::to_owned),
    };
    Ok(match &select.options {
        SessionConfigSelectOptions::Array(all) => {
            let all = all.iter();
            all.map(|one| named(None, &one.value, &one.name)).collect()
        }
        SessionConfigSelectOptions::Array2(groups) => {
            let all = groups.iter().flat_map(|group| {
                let ones = group.options.iter();
                ones.map(|one| named(Some(&group.name), &one.value, &one.name))
            });
            all.collect()
        }
    })
}

/// The agent's answer to `question`; `hear` is told all of it so far each time more of it comes. The
/// session lasts as long as the connection, which is the question's own: drop it to give the question
/// up, and after the answer.
///
/// # Errors
///
/// When there is no answer: why.
pub async fn ask<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
    on: &mut Connection<R, W>,
    question: Question,
    mut hear: impl FnMut(&str),
) -> Result<String, NoAnswer> {
    let made = begun(on, &question).await?;
    calmed(on, &made).await?;
    let shown = question.pictures.into_iter();
    let shown = shown.map(|one| ContentBlock::Image(ImageContent::new(one.data, one.kind)));
    let text = ContentBlock::Text(TextContent::new(question.text));
    let what = shown.chain([text]).collect();
    let session = made.session_id;
    let taken = on
        .request::<agent::SessionPrompt>(&PromptRequest::new(session.clone(), what))
        .await?;
    let mut turn = Turn::of(session);
    let meanwhile: Vec<Heard> = std::iter::from_fn(|| on.heard_already()).collect();
    if meanwhile.iter().any(reaches) {
        return Err(NoAnswer::Reached);
    }
    let mut came = turn.listen(taken.message_id, meanwhile);
    let mut told = String::new();
    loop {
        if let Some(outcome) = came {
            return answered(outcome);
        }
        let said = turn.said();
        if said != told {
            told = said;
            hear(&told);
        }
        let heard = on.heard().await?;
        if reaches(&heard) {
            return Err(NoAnswer::Reached);
        }
        came = turn.hear(heard);
    }
}

fn answered(outcome: Outcome) -> Result<String, NoAnswer> {
    match outcome {
        Outcome::Said(said) if !said.trim().is_empty() => Ok(said),
        Outcome::Said(_) => Err(NoAnswer::Nothing("The agent gave no answer".to_owned())),
        Outcome::Asks(_) => Err(NoAnswer::Reached),
        Outcome::Stopped => Err(NoAnswer::Nothing("The question was stopped".to_owned())),
        Outcome::BrokeOff(why) => Err(NoAnswer::Nothing(why)),
    }
}

/// A system session, with nothing said in it.
async fn begun<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
    on: &mut Connection<R, W>,
    question: &Question,
) -> Result<NewSessionResponse, NoAnswer> {
    let mut ask = NewSessionRequest::new(question.folder.clone());
    let mut about = BTreeMap::new();
    about.insert(meta::AiLocalixKind::NAME.to_owned(), "system".into());
    let mut options = Vec::new();
    let mut choose = |id: &str, value: &str| {
        let chosen = InitialSessionConfigOptionId::new(id.to_owned(), value.to_owned());
        options.push(InitialSessionConfigOption::Id(chosen));
    };
    if let Some(model) = &question.model {
        choose("model", model);
        let agent = model.split('/').next().unwrap_or_default();
        let pick = HarnessPick::new(agent.to_owned());
        let set = meta::AiLocalixHarnessAsHarnessPick::set(&mut about, &pick);
        set.map_err(|why| Failed::Unwritten {
            method: "session/new",
            why: why.to_string(),
        })?;
    }
    if question.briefly {
        for id in THOUGHT {
            choose(id, "low");
        }
    }
    ask.meta = Some(Some(about));
    ask.config_options = Some(options);
    let made = on.request::<agent::SessionNew>(&ask).await?;
    let told = made.meta.as_ref().and_then(Option::as_ref);
    let kind = told.and_then(|told| told.get(meta::AiLocalixKind::NAME));
    if kind.and_then(|kind| kind.as_str()) == Some("system") {
        Ok(made)
    } else {
        Err(NoAnswer::OlderDaemon)
    }
}

/// Puts the session in its calmest mode.
async fn calmed<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
    on: &mut Connection<R, W>,
    made: &NewSessionResponse,
) -> Result<(), NoAnswer> {
    let options = made.config_options.as_deref().unwrap_or_default();
    let offered = select(options, "mode").ok_or(NoAnswer::NoCalmMode)?;
    let values: Vec<&str> = match &offered.options {
        SessionConfigSelectOptions::Array(all) => all.iter().map(|one| &*one.value).collect(),
        SessionConfigSelectOptions::Array2(groups) => {
            let all = groups.iter().flat_map(|group| &group.options);
            all.map(|one| &*one.value).collect()
        }
    };
    let value = calmest(&values).ok_or(NoAnswer::NoCalmMode)?;
    if value == offered.current_value {
        return Ok(());
    }
    let set = SetSessionConfigOptionRequest::Id(SetSessionConfigOptionRequestId::new(
        made.session_id.clone(),
        offered.config_id.clone(),
        value.to_owned(),
    ));
    on.request::<agent::SessionSetConfigOption>(&set).await?;
    Ok(())
}

/// Whether the agent does more than answer.
fn reaches(heard: &Heard) -> bool {
    match heard {
        Heard::Request(_) => true,
        Heard::Notification(Notification::SessionUpdate(news)) => {
            matches!(news.update, SessionUpdate::ToolCallUpdate(_))
        }
        _ => false,
    }
}

/// Some agents give a mode as an address that ends in its name.
fn calmest<'a>(values: &[&'a str]) -> Option<&'a str> {
    let named = |value: &str, name| value.rsplit('#').next() == Some(name);
    CALM.iter()
        .find_map(|calm| values.iter().find(|value| named(value, calm)))
        .copied()
}

fn select<'a>(
    options: &'a [SessionConfigOption],
    category: &str,
) -> Option<&'a SessionConfigOptionSelect> {
    options.iter().find_map(|option| match option {
        SessionConfigOption::Select(one)
            if one.category.as_ref().and_then(Option::as_deref) == Some(category) =>
        {
            Some(one)
        }
        _ => None,
    })
}

#[cfg(test)]
mod tests {
    use super::calmest;

    #[test]
    fn of_the_modes_an_agent_has_the_calmest_is_taken() {
        assert_eq!(
            calmest(&["workspace-write", "read-only"]),
            Some("read-only")
        );
        assert_eq!(calmest(&["auto", "default", "plan"]), Some("default"));
        assert_eq!(
            calmest(&["https://a.example/m#agent", "https://a.example/m#plan"]),
            Some("https://a.example/m#plan")
        );
        assert_eq!(calmest(&["bypass"]), None);
    }
}
