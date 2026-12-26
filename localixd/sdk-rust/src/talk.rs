//! A dialog of an application's own with an agent that only answers ([`crate::ask`]): asked one question
//! after another, each finding what was said before. One that stays (`Question::stays`, the kind
//! `aside`) is gone on with by the next connection too, after the application or localixd was closed: the
//! agent itself keeps what was said.

use std::collections::BTreeMap;
use std::time::Duration;

use serde_json::json;
use tokio::io::{AsyncRead, AsyncWrite};

use crate::ask::{ASIDE, NoAnswer, Picture, Question, Told, answered, begun, kind, passed, refuse};
use crate::calm::{Calm, select, set};
use crate::connection::{Connection, Heard};
use crate::failed::Failed;
use crate::level::{self, Level};
use crate::protocol::client::Notification;
use crate::protocol::types::{
    CancelSessionNotification, ContentBlock, DeleteSessionRequest, ImageContent, PromptRequest,
    ReplayFrom, ResumeSessionRequest, SessionConfigOption, SessionUpdate, TextContent,
};
use crate::protocol::{agent, meta, meta::Key as _};
use crate::turn::{Said, Turn, said_in};

/// How long an agent started for the dialog is waited for to say its modes.
const WAKES: Duration = Duration::from_secs(30);
/// How much of what was said is read back: the newest turns, within so many bytes.
const TURNS: u32 = 40;
const BYTES: u32 = 1 << 20;

/// A session asked one question after another: it is made and its agent runs before the first, and its
/// calmest mode is asked for before each, whatever was told of the last one.
#[derive(Clone, Debug)]
pub struct Talk {
    session: String,
    calm: Calm,
    levels: Vec<Level>,
    looks: bool,
}

impl Talk {
    /// Begins one, of `about`'s folder, model and tools; its text and pictures are not asked yet. It
    /// lasts as long as the connection, unless it stays.
    ///
    /// # Errors
    ///
    /// When localixd begins none, or the agent has no mode in which it only answers.
    pub async fn begin<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
        on: &mut Connection<R, W>,
        about: &Question,
    ) -> Result<Self, NoAnswer> {
        let made = begun(on, about).await?;
        let session = made.session_id;
        let options = made.config_options.unwrap_or_default();
        match Self::ready(on, session.clone(), options, about).await {
            Ok(talk) => Ok(talk),
            Err(why) => {
                if about.stays {
                    // Nobody is told its id. What is wrong is why there is no dialog, not this.
                    let _ = forget(on, &session).await;
                }
                Err(why)
            }
        }
    }

    /// Goes on with the one of this id that stayed, in `about`'s folder and with its model: the dialog, and
    /// what was said in it, its newest part.
    ///
    /// # Errors
    ///
    /// When it cannot be: [`Failed::is_gone`] when it was deleted, a refusal when the model is another
    /// agent's.
    pub async fn again<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
        on: &mut Connection<R, W>,
        id: &str,
        about: &Question,
    ) -> Result<(Self, Vec<Said>), NoAnswer> {
        let mut ask = ResumeSessionRequest::new(id.to_owned(), about.folder.clone());
        let page = json!({
            "type": "_ai.localix/page", "turns": TURNS, "bytes": BYTES, "light": true,
        });
        let page = serde_json::from_value::<ReplayFrom>(page).map_err(|why| Failed::Unwritten {
            method: "session/resume",
            why: why.to_string(),
        })?;
        ask.replay_from = Some(Some(page));
        let told = on.request::<agent::SessionResume>(&ask).await?;
        if kind(told.meta.as_ref()) != Some(ASIDE) {
            return Err(NoAnswer::OlderDaemon);
        }
        let about_it = told.meta.flatten().unwrap_or_default();
        let options = told.config_options.unwrap_or_default();
        let mut options = awake(on, id, options).await?;
        if let (Some(model), Some(offered)) = (&about.model, select(&options, "model")) {
            // Its modes may be others than those of the model before.
            options = set(on, id, &offered.config_id, model).await?;
        }
        let talk = Self::ready(on, id.to_owned(), options, about).await?;
        Ok((talk, said(&about_it)))
    }

    /// The dialog in `session`, which has `options` with the model it is asked by: the agent thinks as long
    /// as it is to, and is in its calmest mode.
    async fn ready<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
        on: &mut Connection<R, W>,
        session: String,
        options: Vec<SessionConfigOption>,
        about: &Question,
    ) -> Result<Self, NoAnswer> {
        let options = level::put(on, &session, options, about.level()).await?;
        let calm = Calm::of(&options)?;
        calm.put(on, &session).await?;
        Ok(Self {
            session,
            calm,
            levels: level::levels(&options),
            looks: about.looks,
        })
    }

    /// How long its agent can be told to think with the model it has, in the agent's own order: what
    /// [`Question::thinks`] takes. Empty where the agent does not say.
    #[must_use]
    pub fn levels(&self) -> &[Level] {
        &self.levels
    }

    /// Its id, by which one that stays is gone on with.
    #[must_use]
    pub fn id(&self) -> &str {
        &self.session
    }

    /// The agent's answer, `hear` told of it as it comes. Once `stop` is ready the agent is stopped, and
    /// the session is good for the next question; a wait that is dropped leaves the agent answering.
    ///
    /// # Errors
    ///
    /// When there is no answer: why.
    pub async fn ask<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
        &mut self,
        on: &mut Connection<R, W>,
        text: String,
        pictures: Vec<Picture>,
        stop: impl Future<Output = ()>,
        hear: impl FnMut(Told<'_>),
    ) -> Result<String, NoAnswer> {
        let came = self.asked(on, text, pictures, stop, hear).await;
        if came == Err(NoAnswer::Reached) {
            // One that stays would go on with it, nobody watching.
            self.cancel(on).await?;
        }
        came
    }

    async fn asked<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
        &mut self,
        on: &mut Connection<R, W>,
        text: String,
        pictures: Vec<Picture>,
        stop: impl Future<Output = ()>,
        mut hear: impl FnMut(Told<'_>),
    ) -> Result<String, NoAnswer> {
        let shown = pictures.into_iter();
        let shown = shown.map(|one| ContentBlock::Image(ImageContent::new(one.data, one.kind)));
        let text = ContentBlock::Text(TextContent::new(text));
        let what = shown.chain([text]).collect();
        self.settle(on).await?;
        let taken = on
            .request::<agent::SessionPrompt>(&PromptRequest::new(self.session.clone(), what))
            .await?;
        let mut turn = Turn::of(self.session.clone());
        let mut meanwhile = Vec::new();
        while let Some(heard) = on.heard_already() {
            if let Some(heard) = self.hears(on, heard, &mut hear).await? {
                meanwhile.push(heard);
            }
        }
        let mut came = turn.listen(taken.message_id, meanwhile);
        let mut told = String::new();
        let mut stop = std::pin::pin!(stop);
        let mut stopped = false;
        loop {
            if let Some(outcome) = came {
                return answered(outcome);
            }
            let said = turn.said();
            if said != told {
                told = said;
                hear(Told::Said(&told));
            }
            let heard = tokio::select! {
                heard = on.heard() => heard?,
                () = &mut stop, if !stopped => {
                    stopped = true;
                    self.cancel(on).await?;
                    came = None;
                    continue;
                }
            };
            let heard = self.hears(on, heard, &mut hear).await?;
            came = heard.and_then(|heard| turn.hear(heard));
        }
    }

    /// Makes the session ready for a question. Nothing was read since the last one: its agent may have
    /// asked for something since, and its process may have been started again, in a mode of its own.
    async fn settle<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
        &self,
        on: &mut Connection<R, W>,
    ) -> Result<(), NoAnswer> {
        quieted(on).await?;
        self.calm.put(on, &self.session).await?;
        // All that was told before that answer is of the mode before it.
        Ok(quieted(on).await?)
    }

    /// What is heard of the turn: an agent that leaves its calm mode in the middle of it is left.
    async fn hears<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
        &self,
        on: &mut Connection<R, W>,
        heard: Heard,
        hear: &mut impl FnMut(Told<'_>),
    ) -> Result<Option<Heard>, NoAnswer> {
        if modes(&heard, &self.session).is_some_and(|options| self.calm.is_left(options)) {
            return Err(NoAnswer::Reached);
        }
        passed(on, heard, self.looks, hear).await
    }

    async fn cancel<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
        &self,
        on: &mut Connection<R, W>,
    ) -> Result<(), Failed> {
        let cancel = CancelSessionNotification::new(self.session.clone());
        on.notify::<agent::SessionCancel>(&cancel).await
    }
}

/// Deletes a dialog that stayed, here and in its agent. One that is not there is no failure.
///
/// # Errors
///
/// When localixd or the agent does not delete it.
pub async fn forget<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
    on: &mut Connection<R, W>,
    id: &str,
) -> Result<(), Failed> {
    let ask = DeleteSessionRequest::new(id.to_owned());
    match on.request::<agent::SessionDelete>(&ask).await {
        Err(why) if !why.is_gone() => Err(why),
        _ => Ok(()),
    }
}

/// What was told is no part of the next question, and what is asked is refused: an agent that waits for
/// an answer would wait through it.
async fn quieted<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
    on: &mut Connection<R, W>,
) -> Result<(), Failed> {
    while let Some(heard) = on.heard_already() {
        if let Heard::Request(asked) = heard {
            refuse(on, asked).await?;
        }
    }
    Ok(())
}

/// The options a session has now, where they were told.
fn modes<'a>(heard: &'a Heard, session: &str) -> Option<&'a [SessionConfigOption]> {
    match heard {
        Heard::Notification(Notification::SessionUpdate(news)) if news.session_id == session => {
            match &news.update {
                SessionUpdate::ConfigOptionUpdate(told) => Some(&told.config_options),
                _ => None,
            }
        }
        _ => None,
    }
}

/// The options, once they are known: localixd answers for an agent that it has yet to start, which says
/// its own when it runs.
async fn awake<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
    on: &mut Connection<R, W>,
    session: &str,
    options: Vec<SessionConfigOption>,
) -> Result<Vec<SessionConfigOption>, NoAnswer> {
    if select(&options, "mode").is_some() {
        return Ok(options);
    }
    let told = async {
        loop {
            let heard = on.heard().await?;
            if let Some(told) = modes(&heard, session)
                && select(told, "mode").is_some()
            {
                return Ok(told.to_vec());
            }
        }
    };
    let told = tokio::time::timeout(WAKES, told).await;
    told.unwrap_or(Err(NoAnswer::NoCalmMode))
}

/// What was said, from the page of history in a resume's `_meta`; nothing where there is none.
fn said(told: &BTreeMap<String, serde_json::Value>) -> Vec<Said> {
    let page = meta::AiLocalixPage::get(told).ok().flatten();
    let updates = page.into_iter().flat_map(|page| page.updates);
    let updates = updates.filter_map(|mut one| {
        // One this build cannot read is no message.
        serde_json::from_value::<SessionUpdate>(one.remove("update")?).ok()
    });
    said_in(updates)
}

#[cfg(test)]
#[path = "talk_tests.rs"]
mod tests;
