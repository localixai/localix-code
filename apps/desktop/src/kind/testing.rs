//! A kind for tests: it keeps what it was told, and says it back.

use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use serde_json::Value;

use super::{About, Kind, Said, Tab, Told};

pub static ECHO: About = About {
    id: "echo",
    letter: 'x',
    title: "Echo",
    holds: "What it was told",
    glyph: "M3 8h10",
    fields: &[(
        "say",
        r#"{"type": "string", "description": "echo: what to say back."}"#,
    )],
    guide: "Says back what it is told with `say`.",
    instead: "An echo is told with `say`.",
    closed: "The person closed the echo's tab.",
    keys: "cmd+alt+e",
    document: false,
};

/// What the echo heard, in order: `loaded`, `call …`, `posted …`, `told …`.
#[derive(Default)]
pub struct Echo {
    pub heard: Mutex<Vec<String>>,
    /// What it says of itself when that is not [`ECHO`].
    pub about: Option<&'static About>,
    /// Its tab is a session's companion, as the chat's is.
    pub companion: bool,
    /// It is the person's alone, as the Store is: no tool acts in it.
    pub personal: bool,
    /// Its tabs show a turn's changes, opened only from a chat.
    pub changes: bool,
    /// Woken as it is told something (`told`).
    pub more: Condvar,
}

impl Echo {
    /// An echo listed as this thread's only kind.
    pub fn installed() -> Arc<Self> {
        let echo = Arc::new(Self::default());
        super::install(vec![Arc::clone(&echo) as Arc<dyn Kind>]);
        echo
    }

    /// An echo that says `about` of itself.
    pub fn of(about: &'static About) -> Arc<dyn Kind> {
        Arc::new(Self {
            about: Some(about),
            ..Self::default()
        })
    }

    /// An echo that says `about` of itself and whose tab is a session's companion.
    pub fn companion(about: &'static About) -> Arc<dyn Kind> {
        Arc::new(Self {
            about: Some(about),
            companion: true,
            ..Self::default()
        })
    }

    /// An echo that says `about` of itself and whose tabs show a turn's changes.
    pub fn changes(about: &'static About) -> Arc<dyn Kind> {
        Arc::new(Self {
            about: Some(about),
            changes: true,
            ..Self::default()
        })
    }

    pub fn heard(&self) -> Vec<String> {
        crate::lock(&self.heard).clone()
    }

    /// What it heard once it heard something that starts with `wanted`, waiting up to `most`;
    /// none when that never came.
    pub fn until(&self, wanted: &str, most: Duration) -> Option<Vec<String>> {
        let heard = crate::lock(&self.heard);
        let came = |heard: &mut Vec<String>| !heard.iter().any(|one| one.starts_with(wanted));
        let (heard, waited) = self.more.wait_timeout_while(heard, most, came).ok()?;
        (!waited.timed_out()).then(|| heard.clone())
    }
}

impl Kind for Echo {
    fn about(&self) -> &'static About {
        self.about.unwrap_or(&ECHO)
    }

    fn page(&self, title: &str) -> String {
        format!("<title>{title}</title>")
    }

    fn loaded(&self, tab: &Arc<dyn Tab>) {
        crate::lock(&self.heard).push("loaded".into());
        tab.paint("draw()");
    }

    fn call(&self, args: &Value, _: &Arc<dyn Tab>) -> Result<Said, String> {
        let say = args.get("say").and_then(Value::as_str);
        let say = say.ok_or("`say` is needed")?;
        crate::lock(&self.heard).push(format!("call {say}"));
        Ok(Said {
            report: format!("said {say}"),
            state: Some(self.text()),
        })
    }

    fn posted(&self, body: &str, _: &Arc<dyn Tab>) {
        crate::lock(&self.heard).push(format!("posted {body}"));
    }

    fn text(&self) -> String {
        format!("echo: {}", self.heard().join(", "))
    }

    fn summary(&self) -> String {
        format!("{} heard", self.heard().len())
    }

    /// A document of a path, when opened with one: titled by it, which it hears (`titled …`).
    fn title_for(&self, data: &Value) -> String {
        match data.get("path").and_then(Value::as_str) {
            Some(path) => {
                crate::lock(&self.heard).push(format!("titled {path}"));
                path.into()
            }
            None => self.about().title.into(),
        }
    }

    fn shows(&self, data: &Value) -> Option<String> {
        data.get("path").and_then(Value::as_str).map(String::from)
    }

    fn closed(&self, key: &str) {
        crate::lock(&self.heard).push(format!("closed {key}"));
    }

    fn companion(&self) -> bool {
        self.companion
    }

    fn shows_changes(&self) -> bool {
        self.changes
    }

    fn tooled(&self) -> bool {
        !self.personal
    }

    fn told(&self, _: &Arc<dyn Tab>, told: &Told<'_>) {
        let heard = match told {
            Told::Editor(editor) => format!("told editor {editor}"),
            Told::Sources(sources) => format!("told sources {sources}"),
            Told::Icons(_) => "told icons".into(),
            Told::Dropped(paths) => format!("told dropped {paths:?}"),
            Told::Start(prompt) => format!("told start {prompt}"),
            Told::Screen(screen) => format!("told screen {screen}"),
            Told::Tips(tips) => format!("told tips {tips}"),
        };
        crate::lock(&self.heard).push(heard);
        self.more.notify_all();
    }
}
