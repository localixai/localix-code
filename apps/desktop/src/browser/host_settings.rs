//! The window's own Settings, a tab of the side as a terminal is (`s1`): opened by its shortcut
//! or the side's gear, in the project shown; what the person changes there is kept (settings.rs)
//! and the whole window takes it at once: the menus' shortcuts, the theme, the glass, the fonts.
//! Its Updates are update.rs's: the page is told whenever how far an update is changed, and the
//! checks made for the person start here. Its two rows that localixd keeps (settings_daemon.rs)
//! are drawn as held; a change of one is told to the app (`Heard::Setting`), which sets it in
//! localixd, and the page is drawn again with localixd's answer (`said`).

use std::sync::{Arc, Weak};

use super::super::{Browser, Cmd, Shared};
use super::On;
use super::clicks::act;
use crate::browser::deck::Deck;
use crate::browser::panel::Panel;
use crate::browser::settings;
use crate::browser::settings::SettingsPlace;
use crate::browser::strip::{Click, Key, SETTINGS};
use crate::browser::{localixd_settings, settings_in, updates};

/// The page, as settings.html is.
const PAGE: &str = include_str!("settings.html");
/// The SHA-384 of the page's one script: the page's policy runs it alone.
const SCRIPT_SHA384: &str = include_str!("settings.sha384");

/// The page, its script run by its hash.
fn page() -> String {
    PAGE.replacen("/*SETTINGS_REACT*/", include_str!("settings.bundle.js"), 1)
        .replacen("/*REVEAL_JS*/", include_str!("../page/reveal.js"), 1)
        .replacen("{{hash}}", SCRIPT_SHA384, 1)
}

impl On<'_> {
    /// Settings shown (`settings`), and the place `place` names in it, if it names one, brought
    /// into view and lit: the status bar's localixd goes to localixd, an update to Updates.
    pub(super) fn settings_at(&mut self, place: Option<SettingsPlace>) {
        self.settings();
        let Some(place) = place else { return };
        if let Some(panel) = crate::lock(&self.shared.settings).as_ref() {
            panel.paint(&crate::page::reveal(place.name()));
        }
    }

    /// Settings shown: its tab made the first time, and kept (hidden when the person closes it)
    /// after. It is the window's own, of no project, and its values the whole app's: it opens in
    /// the work session the person is in (settings_in.rs), and closing that never closes it.
    pub(super) fn settings(&mut self) {
        let key = Key(SETTINGS);
        self.settings_placed();
        let alive = crate::lock(&self.shared.settings)
            .as_ref()
            .is_some_and(|panel| panel.alive());
        if alive && act(self.deck, Click::Show(key), self.shared).is_ok() {
            paint_update(self.shared);
            return read_daemon(self.shared);
        }
        // Gone with the window: the old one's end reaches the loop before the new one's start.
        let mut kept = crate::lock(&self.shared.settings);
        drop(kept.take());
        let browser = Browser {
            proxy: self.proxy.clone(),
            shared: Arc::clone(self.shared),
        };
        let panel = browser.panel(SETTINGS, "Settings", page());
        let (shared, proxy) = (Arc::downgrade(self.shared), self.proxy.clone());
        panel.keyboard(Arc::new(move |posted: &str| {
            changed(&shared, &proxy, posted)
        }));
        panel.paint(&script(&settings::now(), None));
        panel.paint(&update_script());
        panel.paint(&daemon_script());
        *kept = Some(panel);
        drop(kept);
        read_daemon(self.shared);
    }

    /// Settings put in the session in sight, a document of it; where there is none (a window
    /// with no tab), of no project. Shown from Settings itself, it stays where it is.
    fn settings_placed(&mut self) {
        let key = Key(SETTINGS).name();
        let shown = self
            .deck
            .as_ref()
            .and_then(Deck::shown_key)
            .map(|shown| shown.name());
        if shown.as_deref() == Some(key.as_str()) && settings_in::place().is_some() {
            return;
        }
        // Out of the session it was in, into the one in sight.
        self.settings_closed();
        let group = shown
            .as_ref()
            .and_then(|shown| crate::lock(&self.shared.groups).get(shown).cloned());
        let window = self.shared.in_use.load(std::sync::atomic::Ordering::SeqCst);
        let place = shown.zip(group.filter(|group| !group.is_empty()));
        let placed = place.is_some_and(|(pane, group)| {
            let mut arranged = crate::lock(&self.shared.arranged);
            let Some(session) = arranged.get_mut(&(window, group.clone())) else {
                return false;
            };
            let Some(session) = settings_in::put(Arc::make_mut(session), &pane, None) else {
                return false;
            };
            crate::lock(&self.shared.groups).insert(key.clone(), group.clone());
            settings_in::opened(settings_in::Place {
                window,
                group,
                pane,
                session: Some(session),
            });
            true
        });
        if !placed {
            settings_in::closed();
        }
        self.arranged_here();
    }

    /// Settings closed (or of no session): out of the session it was in.
    pub(super) fn settings_closed(&mut self) {
        if let Some(place) = settings_in::place() {
            let mut arranged = crate::lock(&self.shared.arranged);
            if let Some(session) = arranged.get_mut(&(place.window, place.group)) {
                settings_in::take(Arc::make_mut(session));
            }
        }
        settings_in::closed();
        let key = Key(SETTINGS).name();
        crate::lock(&self.shared.groups).insert(key, String::new());
    }

    /// The app menu's Check for Updates…: Settings shown, where it is said how the check goes.
    pub(super) fn check_for_updates(&mut self) {
        self.settings_at(Some(SettingsPlace::Updates));
        crate::update::app().check();
    }

    /// The settings changed: every page and the menus take them.
    pub(super) fn restyled(&mut self) {
        #[cfg(target_os = "macos")]
        crate::browser::app_menu::install(self.proxy);
        self.restyle_deck();
    }

    /// This window's pages take the settings as they are now.
    pub(super) fn restyle_deck(&mut self) {
        if let Some(open) = self.deck.as_mut() {
            open.restyle(&settings::now());
        }
    }
}

/// The page's call that draws `settings`, and the two localixd keeps as held, with what was
/// wrong with the last change.
fn script(settings: &settings::Settings, error: Option<&str>) -> String {
    let mut page = settings.page();
    settings::daemon::held().now().shown_in(&mut page);
    format!(
        "P({page},{})",
        serde_json::to_string(&error).unwrap_or_else(|_| "null".into())
    )
}

/// Settings, when it is open, drawn again as the settings are now: localixd told the two it
/// keeps, after a change of any client's or as the answer to the person's own, or refused that
/// (`error`, its words, shown as any change's that did not take).
pub(in crate::browser) fn said(shared: &Shared, error: Option<&str>) {
    // Painted with the lock let go: the window's loop takes it too.
    let brush = crate::lock(&shared.settings).as_ref().map(Panel::brush);
    if let Some(panel) = brush {
        panel.paint(&script(&settings::now(), error));
    }
}

/// The page's call that draws how far the app's update is.
fn update_script() -> String {
    let row = updates::row(&crate::update::app().told(), crate::now());
    format!(
        "U({})",
        serde_json::to_string(&row).unwrap_or_else(|_| "null".into())
    )
}

/// The page's call that draws its localixd section.
fn daemon_script() -> String {
    let told = crate::update::localixd().told();
    let chosen = settings::now().localixd;
    let section = localixd_settings::section(&told, chosen.as_deref());
    format!("D({section})")
}

/// Settings, when it is open, told how far the app's update is, and which localixd the chats use.
fn paint_update(shared: &Shared) {
    // Painted with the lock let go: the window's loop takes it too.
    let brush = crate::lock(&shared.settings).as_ref().map(Panel::brush);
    if let Some(panel) = brush {
        panel.paint(&update_script());
        panel.paint(&daemon_script());
    }
}

/// Which localixd a chat would start, looked for, and its agents asked, on a thread (a login
/// shell's `PATH` and the agents' commands take a moment); Settings drawn again with each answer.
/// `before`, where given, runs first on that thread (the person's Restart).
fn read_daemon(shared: &Arc<Shared>) {
    read_daemon_after(shared, None);
}

/// What runs first on the reading thread, given the program found.
type Before = Box<dyn FnOnce(&std::path::Path) + Send>;

fn read_daemon_after(shared: &Arc<Shared>, before: Option<Before>) {
    if !localixd_settings::begin_reading() {
        return;
    }
    let shared = Arc::downgrade(shared);
    let paint = move || {
        if let Some(shared) = shared.upgrade() {
            paint_update(&shared);
        }
    };
    paint();
    let read = std::thread::Builder::new()
        .name("settings-localixd".into())
        .spawn(move || {
            let path = crate::browser::agents::fresh_commands_path();
            let found = crate::update::localixd().look(path.as_deref());
            if let (Some(found), Some(before)) = (&found, before) {
                before(&found.program);
            }
            localixd_settings::read_agents(
                found.as_ref().map(|found| found.program.as_path()),
                path.as_deref(),
            );
            paint();
        });
    if let Err(why) = read {
        localixd_settings::end_reading();
        log::warn!("settings: localixd not read (no thread: {why})");
    }
}

/// What the person did in the page's localixd: choose a copy, go back to the one found, show it
/// in the Finder, restart its shared daemon, or read its agents again.
fn daemon(shared: &Arc<Shared>, proxy: &tao::event_loop::EventLoopProxy<Cmd>, asked: &str) {
    let told = crate::update::localixd().told();
    let program = told.used.map(|used| used.program);
    match asked {
        "choose" => {
            let (weak, proxy) = (Arc::downgrade(shared), proxy.clone());
            crate::browser::platform::pick_file(None, move |picked| {
                let Some(picked) = picked else { return };
                let change = serde_json::json!({ "localixd": picked.display().to_string() });
                changed(&weak, &proxy, &change.to_string());
            });
        }
        "automatic" => changed(&Arc::downgrade(shared), proxy, r#"{"localixd":null}"#),
        "reveal" => {
            if let Some(program) = program {
                crate::browser::platform::reveal(&program);
            }
        }
        "restart" => read_daemon_after(shared, Some(Box::new(localixd_settings::stop))),
        _ => read_daemon(shared),
    }
}

/// The app's updates from here on: Settings and the offer bar are told whenever how far one is
/// changed, and one is looked for while the person's settings say to. Never for windows the
/// person does not see (a test's).
pub(super) fn watch_updates(shared: &Arc<Shared>, proxy: &tao::event_loop::EventLoopProxy<Cmd>) {
    if crate::browser::platform::unseen() {
        return;
    }
    let (shared, proxy) = (Arc::downgrade(shared), proxy.clone());
    crate::update::app().on_change(move || {
        if let Some(shared) = shared.upgrade() {
            paint_update(&shared);
        }
        let _ = proxy.send_event(Cmd::Strip);
    });
    crate::update::app().watch(|| settings::now().updates == updates::Updates::Auto);
    let chosen = || settings::now().localixd.map(std::path::PathBuf::from);
    crate::update::localixd().chosen_by(Arc::new(chosen));
    // The status bar names the localixd chats will use from the app's start: looked for once,
    // off the window's thread (it asks the program its version), never installed or started.
    let looked = std::thread::Builder::new()
        .name("status-localixd".into())
        .spawn(|| {
            let path = crate::browser::agents::fresh_commands_path();
            crate::update::localixd().look(path.as_deref());
        });
    if let Err(why) = looked {
        log::warn!("status: localixd not looked for (no thread: {why})");
    }
}

/// What the person did in the page's Updates: a check, the restart into what is ready, or the
/// notes of a release, opened in their Chrome.
fn update(shared: &Shared, asked: &str) {
    match asked {
        "check" => crate::update::app().check(),
        "apply" => shared.heard("", crate::browser::Heard::Update),
        version => {
            let notes = updates::notes(version);
            if !crate::browser::platform::open_web(&notes) {
                log::warn!("window: the system did not open {notes}");
            }
        }
    }
}

/// What the person did on the page (JSON): an update asked for, else a change of the settings
/// (settings.rs `change`), kept, the page drawn again and the window told. It runs on the
/// window's thread, as the page's message comes: a change is a small file written.
fn changed(shared: &Weak<Shared>, proxy: &tao::event_loop::EventLoopProxy<Cmd>, posted: &str) {
    let asked: serde_json::Value = serde_json::from_str(posted).unwrap_or_default();
    let Some(shared) = shared.upgrade() else {
        return;
    };
    if let Some(asked) = asked["update"].as_str() {
        return update(&shared, asked);
    }
    if let Some(asked) = asked["daemon"].as_str() {
        return daemon(&shared, proxy, asked);
    }
    // A row localixd keeps is set there by the app: the page, which shows the choice already,
    // is drawn again with localixd's answer.
    match settings::daemon::asked(&asked) {
        Ok(kept) if !kept.is_empty() => {
            for (key, value) in &kept {
                shared.heard("", crate::browser::Heard::Setting { key, value });
            }
            return;
        }
        Ok(_) => {}
        Err(why) => return said(&shared, Some(&why)),
    }
    let chose = asked.get("localixd").is_some();
    let change = serde_json::from_str(posted).map_err(|why| why.to_string());
    let (now, error) = match change.and_then(|change| settings::change(&change)) {
        Ok(now) => (now, None),
        Err(why) => (settings::now(), Some(why)),
    };
    let brush = crate::lock(&shared.settings).as_ref().map(Panel::brush);
    if let Some(panel) = brush {
        panel.paint(&script(&now, error.as_deref()));
    }
    if error.is_none() {
        let _ = proxy.send_event(Cmd::Restyle);
        if chose {
            read_daemon(&shared);
        }
    }
}

#[cfg(test)]
#[path = "host_settings_tests.rs"]
mod tests;
