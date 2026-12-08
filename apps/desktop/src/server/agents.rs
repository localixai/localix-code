//! The window's tools served to the agents in its chats: the MCP server (`agent::open`, opened
//! as the first chat asks) and each chat's grant (`desk::Agents`), and the tools themselves
//! over the desk (`agent::Toolbox`). A chat's agent works as its chat (`desk::chat_agent`): what
//! it opens is its own and lands beside the chat, and it sees no other project.

use std::path::Path;
use std::sync::{Arc, Mutex, Weak};

use serde_json::Value;

use crate::agent::{Door, Grant, Grants, Output, Tool, Toolbox};
use crate::desk::{Call, Desk, Failure, chat_agent};
use crate::kind::Access;

/// Whether the agents reach the window's tools now (the person's setting, read at each use).
pub(super) type Allowed = Arc<dyn Fn() -> bool + Send + Sync>;

/// The grants given to chats and the server they are taken at.
pub(super) struct Agents {
    grants: Arc<Grants>,
    tools: Arc<Tools>,
    door: Mutex<Option<Door>>,
}

impl Agents {
    pub(super) fn new(desk: Weak<Desk>, allowed: Allowed) -> Self {
        Self {
            grants: Arc::default(),
            tools: Arc::new(Tools { desk, allowed }),
            door: Mutex::new(None),
        }
    }

    /// The server's address, opened now if it is not yet; none while the person keeps agents
    /// from the window (Settings, Agents).
    fn url(&self) -> Option<String> {
        if !(self.tools.allowed)() {
            return None;
        }
        let mut door = crate::lock(&self.door);
        if door.is_none() {
            let tools: Arc<dyn Toolbox> = Arc::clone(&self.tools) as Arc<dyn Toolbox>;
            match crate::agent::open(tools, Arc::clone(&self.grants)) {
                Ok(opened) => *door = Some(opened),
                Err(why) => {
                    log::warn!("agents: the window's tools cannot be served: {why}");
                    return None;
                }
            }
        }
        door.as_ref().map(|door| door.url().to_string())
    }
}

impl crate::desk::Agents for Agents {
    fn grant(&self, chat: &str, project: &Path) -> Option<Access> {
        let url = self.url()?;
        let token = hex(&crate::random_bytes::<32>());
        let grant = Grant {
            chat: chat.to_string(),
            project: project.to_path_buf(),
        };
        self.grants.give(token.clone(), grant);
        Some(Access { url, token })
    }

    fn revoke(&self, chat: &str) {
        self.grants.revoke(chat);
    }
}

fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write as _;
    bytes.iter().fold(String::new(), |mut out, byte| {
        let _ = write!(out, "{byte:02x}");
        out
    })
}

/// The window's tools, over the desk, while the person lets the agents reach them.
struct Tools {
    desk: Weak<Desk>,
    allowed: Allowed,
}

/// The refusal while the person keeps agents from the window: what to tell them.
const ACCESS_OFF: &str = "The person turned Agent access off in Localix Code's Settings \
    (Agents): the window's tools are not available until they turn it on again.";

/// What the server is for, read by a host before any tool is.
const INSTRUCTIONS: &str = "The Localix Code window the person watches, which this chat is in: \
    real terminals (a dev server, a REPL, an installer's questions, another agent's interface), \
    files opened for the person, the project's board of cards, and web pages in the person's \
    Chrome (check a page you build, play a UI flow, take a screenshot). One tool, `window`: start \
    with `{\"action\": \"list\"}`: the window as it stands (the project, the work session, \
    its Git branch and uncommitted files, what waits for the person), then what is open in \
    this chat's session and beside it; later \
    give its version back as `since` to read only what changed. What you open lands beside \
    this chat and is yours.";

impl Toolbox for Tools {
    fn instructions(&self) -> String {
        INSTRUCTIONS.into()
    }

    fn tools(&self) -> Vec<Tool> {
        vec![Tool {
            name: "window",
            title: "Localix Code Window",
            description: crate::desk::description(),
            input: crate::desk::schema(),
            reads_only: false,
        }]
    }

    fn call(&self, grant: &Grant, _name: &str, args: &Value) -> Output {
        if !(self.allowed)() {
            return Output::failed(ACCESS_OFF);
        }
        let Some(desk) = self.desk.upgrade() else {
            return Output::failed("The window is closing.");
        };
        let project = match desk.project(&grant.project) {
            Ok(project) => project,
            Err(why) => return Output::failed(why),
        };
        let agent = chat_agent(&grant.chat);
        let owner = Desk::chat_owner(&project, &grant.chat);
        let call = Call {
            owner: &owner,
            project: &project,
            agent: Some(&agent),
            cwd: &grant.project,
            vars: None,
            peek: false,
            again: None,
            person: false,
            window: None,
            from: Some(&grant.chat),
            runs: None,
        };
        match desk.call(&call, args) {
            Ok(mut answered) => {
                let shot = answered.shot.take();
                // Steps that stopped at one that missed are the model's to see as an error.
                let steps = args["action"].as_str() == Some("steps");
                Output {
                    text: answered.text_with(None),
                    image: shot.map(|shot| (shot.jpeg, "image/jpeg".to_string())),
                    failed: steps && answered.missed,
                }
            }
            Err(Failure::Failed(why)) => Output::failed(why),
        }
    }
}

#[cfg(test)]
#[path = "agents_tests.rs"]
mod tests;
