//! A conversation with an agent, for an application that has one at a time on a connection: begun or
//! gone on with, spoken to, and listened to until the agent is done or waits for a person. Any agent
//! localixd runs will do, and nothing here knows one from another. An application that shows
//! conversations as they are uses the [`Connection`] itself.
//!
//! Nothing here has a time limit: that is the application's to set, and a wait may be dropped.

use std::path::{Path, PathBuf};

use tokio::io::{AsyncRead, AsyncWrite};

use crate::connection::Connection;
use crate::failed::Failed;
use crate::protocol::agent;
use crate::protocol::rpc::Request;
use crate::protocol::types::{
    ContentBlock, EnvVariable, McpServer, McpServerStdio, NewSessionRequest, PromptRequest,
    ResumeSessionRequest, SessionRenameParams,
};
use crate::turn::{Outcome, Turn};
use crate::who::Who;

/// Where an agent works, and with what.
#[derive(Clone, Debug)]
pub struct Place {
    folder: PathBuf,
    servers: Vec<Server>,
}

#[derive(Clone, Debug)]
struct Server {
    name: String,
    program: PathBuf,
    args: Vec<String>,
    env: Vec<(String, String)>,
}

impl Place {
    /// A folder, by its whole path.
    #[must_use]
    pub fn new(folder: impl Into<PathBuf>) -> Self {
        Self {
            folder: folder.into(),
            servers: Vec::new(),
        }
    }

    /// With the tools of a program that serves MCP on its standard streams: what the agent calls
    /// them by, the program, what it is started with, and its environment.
    #[must_use]
    pub fn with_tools(
        mut self,
        name: impl Into<String>,
        program: impl Into<PathBuf>,
        args: impl IntoIterator<Item = String>,
        env: impl IntoIterator<Item = (String, String)>,
    ) -> Self {
        self.servers.push(Server {
            name: name.into(),
            program: program.into(),
            args: args.into_iter().collect(),
            env: env.into_iter().collect(),
        });
        self
    }

    /// The folder and the servers as the protocol has them.
    fn written<M: Request>(&self) -> Result<(String, Vec<McpServer>), Failed> {
        let path = |path: &Path| {
            let text = path.to_str().map(str::to_owned);
            text.ok_or_else(|| Failed::Unwritten {
                method: M::METHOD,
                why: format!("{} is no text", path.display()),
            })
        };
        let served = |server: &Server| {
            let mut told = McpServerStdio::new(server.name.clone(), path(&server.program)?);
            told.args = Some(server.args.clone());
            let env = server.env.iter().cloned();
            told.env = Some(
                env.map(|(name, value)| EnvVariable::new(name, value))
                    .collect(),
            );
            Ok(McpServer::Stdio(told))
        };
        let servers = self.servers.iter().map(served);
        Ok((path(&self.folder)?, servers.collect::<Result<_, _>>()?))
    }
}

/// A conversation that is open on a connection.
#[derive(Clone, Debug)]
pub struct Chat {
    turn: Turn,
    who: Who,
    /// What came of the turn already.
    came: Option<Outcome>,
}

impl Chat {
    /// Begins one called `title`, with nothing said in it, answered in by `who`: whom the person set
    /// when it is the default.
    ///
    /// # Errors
    ///
    /// When localixd begins none.
    pub async fn begin<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
        on: &mut Connection<R, W>,
        place: &Place,
        who: &Who,
        title: &str,
    ) -> Result<Self, Failed> {
        let (folder, servers) = place.written::<agent::SessionNew>()?;
        let mut ask = NewSessionRequest::new(folder);
        ask.mcp_servers = Some(servers);
        who.ask_for(&mut ask).map_err(|why| Failed::Unwritten {
            method: agent::SessionNew::METHOD,
            why: why.to_string(),
        })?;
        let made = on.request::<agent::SessionNew>(&ask).await?;
        let named = SessionRenameParams::new(made.session_id.clone(), title.to_owned());
        let renamed = on.request::<agent::AiLocalixSessionRename>(&named).await;
        // Without its name it is a conversation all the same.
        if renamed == Err(Failed::Closed) {
            return Err(Failed::Closed);
        }
        Ok(Self {
            turn: Turn::of(made.session_id),
            who: Who::of(made.meta.flatten(), made.config_options),
            came: None,
        })
    }

    /// Goes on with the one of this id.
    ///
    /// # Errors
    ///
    /// When it cannot be: [`Failed::is_gone`] when somebody deleted it.
    pub async fn resume<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
        on: &mut Connection<R, W>,
        place: &Place,
        id: &str,
    ) -> Result<Self, Failed> {
        let (folder, servers) = place.written::<agent::SessionResume>()?;
        let mut ask = ResumeSessionRequest::new(id.to_owned(), folder);
        ask.mcp_servers = Some(servers);
        let told = on.request::<agent::SessionResume>(&ask).await?;
        Ok(Self {
            turn: Turn::of(id.to_owned()),
            who: Who::of(told.meta.flatten(), told.config_options),
            came: None,
        })
    }

    /// Its id.
    #[must_use]
    pub fn id(&self) -> &str {
        &self.turn.chat
    }

    /// Who answers in it.
    #[must_use]
    pub fn who(&self) -> &Who {
        &self.who
    }

    /// What its turn waits for a person to answer.
    #[must_use]
    pub fn question(&self) -> Option<&str> {
        self.turn.question.as_deref()
    }

    /// Waits until no turn runs in it: what is said then is answered by a turn of its own.
    ///
    /// # Errors
    ///
    /// When the connection is over.
    pub async fn quiet<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
        &mut self,
        on: &mut Connection<R, W>,
    ) -> Result<(), Failed> {
        self.catch_up(on);
        while self.turn.running {
            let heard = on.heard().await?;
            self.turn.hear(heard);
        }
        Ok(())
    }

    /// Says this into it, once under one `key` however often it is sent.
    ///
    /// # Errors
    ///
    /// When localixd does not take it.
    pub async fn say<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
        &mut self,
        on: &mut Connection<R, W>,
        what: Vec<ContentBlock>,
        key: &str,
    ) -> Result<(), Failed> {
        let mut ask = PromptRequest::new(self.id().to_owned(), what);
        ask.idempotency_key = Some(Some(key.to_owned()));
        // What was told before it was sent has nothing of what comes of it.
        self.catch_up(on);
        let taken = on.request::<agent::SessionPrompt>(&ask).await?;
        let meanwhile = std::iter::from_fn(|| on.heard_already());
        self.came = self.turn.listen(taken.message_id, meanwhile);
        Ok(())
    }

    /// Listens to the turn that answers what [`Chat::say`] said, until it is over or waits for a
    /// person. A wait that was dropped is gone on with by the next.
    ///
    /// # Errors
    ///
    /// When the connection is over before it is.
    pub async fn outcome<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
        &mut self,
        on: &mut Connection<R, W>,
    ) -> Result<Outcome, Failed> {
        loop {
            if let Some(outcome) = self.came.take() {
                return Ok(outcome);
            }
            self.came = self.turn.hear(on.heard().await?);
        }
    }

    /// Takes in what arrived already.
    fn catch_up<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(&mut self, on: &mut Connection<R, W>) {
        while let Some(heard) = on.heard_already() {
            self.turn.hear(heard);
        }
    }
}
