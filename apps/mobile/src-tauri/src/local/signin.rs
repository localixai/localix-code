//! Signing an agent in on a server of this phone by a program of its own (ACP's terminal way: the
//! command localixd gives with it, run in the server's system where the agent runs), what it writes shown to the person as it comes (`local://signin`), a line the person
//! types (a code the browser showed) written to it, and its end told. An address it opens goes
//! to the phone's browser through the opener (`watch`), and the browser on this phone reaches a
//! callback the agent listens for on `127.0.0.1`, since proot shares the phone's network.

use std::collections::HashMap;
use std::io;
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager as _, Wry};

use super::files;
use super::manager::Manager;
use super::proot;
use super::screen::Screen;
use super::serve::{self, Talking};

/// One variable a sign-in program is given, as the agent's way names it.
#[derive(Debug, Clone, Deserialize)]
pub struct Named {
    /// Its name.
    pub name: String,
    /// Its value.
    pub value: String,
}

/// A sign-in program the agent names (ACP's terminal way, its command as localixd gives it), run
/// in the server's system where the agent itself runs.
#[derive(Debug, Clone, Deserialize)]
pub struct Way {
    /// The program and its arguments.
    pub argv: Vec<String>,
    /// What it is given besides the server's own environment.
    pub env: Vec<Named>,
}

/// A sign-in as the page reads it.
#[derive(Debug, Clone, Serialize)]
pub struct SignIn {
    /// The server.
    pub id: String,
    /// What it wrote.
    pub lines: Vec<String>,
    /// Whether it ended, and if so whether it succeeded.
    pub ended: Option<bool>,
}

struct Session {
    talking: Option<Talking>,
    view: SignIn,
    screen: Screen,
}

/// The sign-ins running, one per server.
#[derive(Default)]
pub struct SignIns(Mutex<HashMap<String, Session>>);

fn tell(app: &AppHandle<Wry>, view: &SignIn) {
    drop(app.emit("local://signin", view));
}

fn sessions(app: &AppHandle<Wry>) -> tauri::State<'_, Arc<SignIns>> {
    app.state::<Arc<SignIns>>()
}

/// Starts `agent`'s sign-in on server `id`, ending one that runs there.
pub fn start(manager: &Manager, id: &str, way: &Way) -> io::Result<SignIn> {
    stop(&manager.app, id);
    let layout = files::layout(manager, id)?;
    let mut env = files::env(manager, id);
    env.extend(
        way.env
            .iter()
            .map(|each| (each.name.clone(), each.value.clone())),
    );
    let argv: Vec<&str> = way.argv.iter().map(String::as_str).collect();
    let command = proot::command(&layout, &env, &argv);
    let view = SignIn {
        id: id.to_owned(),
        lines: Vec::new(),
        ended: None,
    };
    let app = manager.app.clone();
    let owner = id.to_owned();
    let on_text = move |piece: String| {
        let all = sessions(&app);
        let mut all = all
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(session) = all.get_mut(&owner) {
            session.screen.push(&piece);
            session.view.lines.clone_from(&session.screen.lines);
            tell(&app, &session.view);
        }
    };
    let app = manager.app.clone();
    let owner = id.to_owned();
    let on_end = move |ok: bool| {
        let all = sessions(&app);
        let mut all = all
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(session) = all.get_mut(&owner) {
            session.view.ended = Some(ok);
            session.talking = None;
            tell(&app, &session.view);
        }
    };
    let all = sessions(&manager.app);
    // Kept before the program starts, so its first words find their session.
    all.0
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .insert(
            id.to_owned(),
            Session {
                talking: None,
                view: view.clone(),
                screen: Screen::default(),
            },
        );
    let talking = serve::talk(&command, on_text, on_end)?;
    if let Some(session) = all
        .0
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .get_mut(id)
        && session.view.ended.is_none()
    {
        session.talking = Some(talking);
    }
    Ok(view)
}

/// Writes a line the person typed to the sign-in running on server `id`.
pub fn answer(app: &AppHandle<Wry>, id: &str, text: &str) -> io::Result<()> {
    let all = sessions(app);
    let mut all = all
        .0
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let talking = all
        .get_mut(id)
        .and_then(|session| session.talking.as_mut())
        .ok_or_else(|| io::Error::other("no sign-in is running"))?;
    serve::answer(&mut talking.stdin, text)
}

/// The sign-in of server `id`, if one ran since the app started.
pub fn current(app: &AppHandle<Wry>, id: &str) -> Option<SignIn> {
    let all = sessions(app);
    let all = all
        .0
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    all.get(id).map(|session| session.view.clone())
}

/// Ends the sign-in running on server `id`, if one does.
pub fn stop(app: &AppHandle<Wry>, id: &str) {
    let all = sessions(app);
    let mut all = all
        .0
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if let Some(talking) = all.remove(id).and_then(|session| session.talking) {
        serve::stop(talking.pid);
    }
}
