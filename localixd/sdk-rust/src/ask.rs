//! One question of an application's own to an agent (a text put right, a commit's message): a system
//! session (`ai.localix/kind`), listed and told to nobody, which ends with its connection. The question
//! may carry text from anywhere, so the agent only answers: it is put in a mode that does nothing
//! unasked, one that has no such mode is not asked at all, no leave is given, and a tool it reaches for
//! ends the question, unless it is to look the answer up first (`Question::looks`): then it uses what
//! that mode lets it, and no leave is given all the same. [`Talk`] asks more than once. `ask` of the TypeScript SDK is its like.

use std::collections::BTreeMap;
use std::fmt;

use tokio::io::{AsyncRead, AsyncWrite};

use crate::connection::{Connection, Heard};
use crate::failed::Failed;
use crate::protocol::client::{Notification, Request};
use crate::protocol::types::{
    CancelledPermissionOutcome, HarnessPick, InitialSessionConfigOption,
    InitialSessionConfigOptionId, NewSessionRequest, NewSessionResponse, PermissionOption,
    RequestPermissionOutcome, RequestPermissionResponse, SelectedPermissionOutcome,
    SessionConfigOption, SessionConfigOptionSelect, SessionConfigSelectOptions, SessionUpdate,
    SetSessionConfigOptionRequest, SetSessionConfigOptionRequestId,
};
use crate::protocol::{agent, meta, meta::Key as _};
use crate::talk::Talk;
use crate::turn::Outcome;

/// The modes that do nothing unasked, as agents name them, the one that does least first.
const CALM: [&str; 4] = ["read-only", "ask", "default", "plan"];
/// Where an agent says how long it thinks, each by its own name.
const THOUGHT: [&str; 3] = ["reasoning_effort", "thought_level", "effort"];
/// The kinds of an application's own sessions: a question, and a dialog that stays.
const SYSTEM: &str = "system";
pub(crate) const ASIDE: &str = "aside";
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
    /// The agent may look the answer up first, by the tools its calmest mode needs no leave for: files
    /// of the folder, a search. What it asks leave for is refused, and it goes on without.
    pub looks: bool,
    /// The dialog outlives the connection: [`Talk::again`] goes on with it, and it stays in the agent
    /// until [`forget`](crate::forget) deletes it. In no list all the same.
    pub stays: bool,
    /// The agent is to think little, where it says how long it does.
    pub briefly: bool,
    /// What the text is about, put before it.
    pub pictures: Vec<Picture>,
    /// The question.
    pub text: String,
}

/// What is told of a question under way.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Told<'a> {
    /// All of the answer so far. After a tool it begins anew: what was said before one is no answer.
    Said(&'a str),
    /// What the agent does before it answers, in its own words.
    Does(&'a str),
    /// How much of what the model can hold at once the dialog fills, in tokens.
    Fills {
        /// It holds this much.
        used: u64,
        /// Of this much.
        size: u64,
    },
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

/// The projects the person has open in localixd's clients, by path and name, as localixd orders them.
///
/// # Errors
///
/// When localixd does not say.
pub async fn projects<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
    on: &mut Connection<R, W>,
) -> Result<Vec<(String, String)>, Failed> {
    let all = on.request::<agent::AiLocalixProjectsList>(&None).await?;
    let all = all.projects.into_iter();
    Ok(all.map(|one| (one.path, one.name)).collect())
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

/// The agent's answer to `question`; `hear` is told of it as it comes. The session lasts as long as the
/// connection: drop it to give the question up, and after the answer. [`Talk`] asks more than once.
///
/// # Errors
///
/// When there is no answer: why.
pub async fn ask<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
    on: &mut Connection<R, W>,
    question: Question,
    hear: impl FnMut(Told<'_>),
) -> Result<String, NoAnswer> {
    let mut talk = Talk::begin(on, &question).await?;
    let never = std::future::pending();
    talk.ask(on, question.text, question.pictures, never, hear)
        .await
}

/// What is heard, once what it asks for is refused and what it does is told; an agent that is only to
/// answer and reaches for more is left.
pub(crate) async fn passed<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
    on: &mut Connection<R, W>,
    heard: Heard,
    looks: bool,
    hear: &mut impl FnMut(Told<'_>),
) -> Result<Option<Heard>, NoAnswer> {
    if let Heard::Notification(Notification::SessionUpdate(news)) = &heard
        && let SessionUpdate::UsageUpdate(fills) = &news.update
    {
        let (used, size) = (fills.used.as_u64(), fills.size.as_u64());
        if let (Some(used), Some(size)) = (used, size) {
            hear(Told::Fills { used, size });
        }
    }
    if !looks {
        return if reaches(&heard) {
            Err(NoAnswer::Reached)
        } else {
            Ok(Some(heard))
        };
    }
    match heard {
        Heard::Request(Request::SessionRequestPermission(ask, reply)) => {
            on.respond(reply.result(&refused(&ask.options))).await?;
            Ok(None)
        }
        // A form or a page is for a person, and there is none here.
        Heard::Request(_) => Err(NoAnswer::Reached),
        Heard::Notification(Notification::SessionUpdate(news)) => {
            if let SessionUpdate::ToolCallUpdate(call) = &news.update
                && let Some(Some(title)) = &call.title
            {
                hear(Told::Does(title));
            }
            Ok(Some(Heard::Notification(Notification::SessionUpdate(news))))
        }
        other => Ok(Some(other)),
    }
}

/// No, for this once, where the agent has such an answer: it goes on without. Else nothing is chosen.
fn refused(options: &[PermissionOption]) -> RequestPermissionResponse {
    let once = |one: &&PermissionOption| one.kind == "reject_once";
    let outcome = match options.iter().find(once) {
        Some(no) => {
            RequestPermissionOutcome::Selected(SelectedPermissionOutcome::new(no.option_id.clone()))
        }
        None => RequestPermissionOutcome::Cancelled(CancelledPermissionOutcome::new()),
    };
    RequestPermissionResponse::new(outcome)
}

pub(crate) fn answered(outcome: Outcome) -> Result<String, NoAnswer> {
    match outcome {
        Outcome::Said(said) if !said.trim().is_empty() => Ok(said),
        Outcome::Said(_) => Err(NoAnswer::Nothing("The agent gave no answer".to_owned())),
        Outcome::Asks(_) => Err(NoAnswer::Reached),
        Outcome::Stopped => Err(NoAnswer::Nothing("The question was stopped".to_owned())),
        Outcome::BrokeOff(why) => Err(NoAnswer::Nothing(why)),
    }
}

/// A system session, with nothing said in it.
pub(crate) async fn begun<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
    on: &mut Connection<R, W>,
    question: &Question,
) -> Result<NewSessionResponse, NoAnswer> {
    let mut ask = NewSessionRequest::new(question.folder.clone());
    let mut about = BTreeMap::new();
    let wanted = if question.stays { ASIDE } else { SYSTEM };
    about.insert(meta::AiLocalixKind::NAME.to_owned(), wanted.into());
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
    let made = match on.request::<agent::SessionNew>(&ask).await {
        // It knows kinds, and not this one.
        Err(Failed::Refused { error, .. }) if names_kind(error.data.as_ref()) => {
            return Err(NoAnswer::OlderDaemon);
        }
        made => made?,
    };
    if kind(made.meta.as_ref()) == Some(wanted) {
        Ok(made)
    } else {
        Err(NoAnswer::OlderDaemon)
    }
}

/// Whether a refusal is of the kind that was asked for.
fn names_kind(told: Option<&serde_json::Value>) -> bool {
    told.is_some_and(|told| told.get(meta::AiLocalixKind::NAME).is_some())
}

/// The kind a session is of, as its `_meta` says.
pub(crate) fn kind(told: Option<&Option<BTreeMap<String, serde_json::Value>>>) -> Option<&str> {
    let told = told.and_then(Option::as_ref)?;
    told.get(meta::AiLocalixKind::NAME)?.as_str()
}

/// Puts the session in its calmest mode, of those `options` have.
pub(crate) async fn calmed<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
    on: &mut Connection<R, W>,
    session: &str,
    options: &[SessionConfigOption],
) -> Result<(), NoAnswer> {
    let offered = select(options, "mode").ok_or(NoAnswer::NoCalmMode)?;
    let value = calmest(&values(offered)).ok_or(NoAnswer::NoCalmMode)?;
    set(on, session, offered, value).await
}

/// Gives one of the session's options `value`, unless it has it.
pub(crate) async fn set<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
    on: &mut Connection<R, W>,
    session: &str,
    option: &SessionConfigOptionSelect,
    value: &str,
) -> Result<(), NoAnswer> {
    if value == option.current_value {
        return Ok(());
    }
    let set = SetSessionConfigOptionRequest::Id(SetSessionConfigOptionRequestId::new(
        session.to_owned(),
        option.config_id.clone(),
        value.to_owned(),
    ));
    on.request::<agent::SessionSetConfigOption>(&set).await?;
    Ok(())
}

/// Whether the mode these options say is the calmest there is; one that says none is.
pub(crate) fn calm(options: &[SessionConfigOption]) -> bool {
    select(options, "mode")
        .is_none_or(|mode| calmest(&values(mode)) == Some(mode.current_value.as_str()))
}

fn values(option: &SessionConfigOptionSelect) -> Vec<&str> {
    match &option.options {
        SessionConfigSelectOptions::Array(all) => all.iter().map(|one| &*one.value).collect(),
        SessionConfigSelectOptions::Array2(groups) => {
            let all = groups.iter().flat_map(|group| &group.options);
            all.map(|one| &*one.value).collect()
        }
    }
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

pub(crate) fn select<'a>(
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
