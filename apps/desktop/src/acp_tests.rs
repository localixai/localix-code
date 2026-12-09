//! Each chat tab's link to localixd: ended with its tab, none heard late, and a localixd that
//! is nowhere and cannot be installed said in the page with the command that installs it.

use super::*;
use std::path::Path;
use std::sync::Condvar;
use std::time::Duration;

/// A chat tab with no window: what is painted into it, in order.
struct Painted {
    key: String,
    folder: std::path::PathBuf,
    frames: Mutex<Vec<String>>,
    more: Condvar,
    /// What the tab was asked besides its frames: `ready`, `open <path> <line> <col>`,
    /// `follow <url>`.
    asked: Mutex<Vec<String>>,
}

impl Tab for Painted {
    fn key(&self) -> &str {
        &self.key
    }
    fn folder(&self) -> &Path {
        &self.folder
    }
    fn paint(&self, frame: &str) {
        crate::lock(&self.frames).push(frame.to_owned());
        self.more.notify_all();
    }
    fn ask(&self, _question: &crate::kind::Question) -> Option<crate::kind::Given> {
        None
    }
    fn open_at(&self, path: &Path, line: Option<u32>, col: Option<u32>) {
        let asked = format!("open {} {line:?} {col:?}", path.display());
        crate::lock(&self.asked).push(asked);
    }
    fn ready(&self) {
        crate::lock(&self.asked).push("ready".into());
    }
    fn follow(&self, url: &str) {
        crate::lock(&self.asked).push(format!("follow {url}"));
    }
}

impl Painted {
    /// The frames once one painted contains `wanted`, within a while.
    fn until(&self, wanted: &str) -> Vec<String> {
        let frames = crate::lock(&self.frames);
        let waited = self
            .more
            .wait_timeout_while(frames, Duration::from_secs(5), |frames| {
                !frames.iter().any(|frame| frame.contains(wanted))
            });
        let (frames, timeout) = waited.unwrap();
        assert!(!timeout.timed_out(), "{wanted} never came: {:?}", *frames);
        frames.clone()
    }
}

/// A folder with a `localixd` that says back what it is sent, and a chat tab of it.
fn echoing(name: &str) -> (std::path::PathBuf, Arc<dyn Tab>, Arc<Painted>) {
    let dir = std::env::temp_dir().join(format!("localix-code-chat-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let program = dir.join("localixd");
    std::fs::write(&program, "#!/bin/sh\nexec /bin/cat\n").unwrap();
    let mut perms = std::fs::metadata(&program).unwrap().permissions();
    std::os::unix::fs::PermissionsExt::set_mode(&mut perms, 0o755);
    std::fs::set_permissions(&program, perms).unwrap();
    let painted = Arc::new(Painted {
        key: "c1".into(),
        folder: dir.clone(),
        frames: Mutex::default(),
        more: Condvar::new(),
        asked: Mutex::default(),
    });
    let tab: Arc<dyn Tab> = Arc::clone(&painted) as _;
    (dir, tab, painted)
}

fn no_path() -> Option<OsString> {
    None
}

/// The chat's agents, finding localixd on the PATH a test gives alone: no home, no releases.
fn agents() -> Arc<Agents> {
    let daemon = Daemon::new(crate::update::DaemonGiven {
        home: None,
        releases: "file:///nowhere".into(),
        key: String::new(),
        system: None,
        named: None,
        needs: Version(0, 1, 0),
    });
    Agents::with(no_path, Arc::new(daemon))
}

/// The number of the link a frame is of: its last argument.
fn link(frame: &str) -> String {
    let last = frame.rsplit(',').next().unwrap_or_default();
    last.trim_end_matches(')').to_owned()
}

#[test]
fn a_closed_chat_ends_its_localixd_and_is_no_link_any_more() {
    let (dir, tab, painted) = echoing("closed");
    let agents = agents();
    let path = Some(dir.clone().into_os_string());
    agents.connect_on(&tab, &path, false);
    assert_eq!(agents.summary(), "1 linked to localixd");
    agents.closed("c1");
    assert_eq!(agents.summary(), "0 linked to localixd");
    // A tab gone without being told closed is no link either.
    agents.connect_on(&tab, &path, false);
    assert_eq!(agents.summary(), "1 linked to localixd");
    drop((tab, painted));
    assert_eq!(agents.summary(), "0 linked to localixd");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn what_a_link_said_after_the_next_began_is_not_painted() {
    let (dir, tab, painted) = echoing("again");
    let agents = agents();
    let path = Some(dir.clone().into_os_string());
    agents.connect_on(&tab, &path, false);
    agents.posted("{\"id\":1}", &tab);
    painted.until("{\"id\":1}");
    agents.connect_on(&tab, &path, false);
    agents.posted("{\"id\":2}", &tab);
    let seen = painted.until("{\"id\":2}");
    let begun: Vec<usize> = (seen.iter().enumerate())
        .filter(|(_, frame)| frame.starts_with("A(\"begun\""))
        .map(|(at, _)| at)
        .collect();
    assert_eq!(begun.len(), 2, "{seen:?}");
    // The first link ended as the second began: its end is not told after the second began.
    let after = seen.get(begun[1]..).unwrap_or_default();
    assert!(
        after.iter().all(|frame| !frame.starts_with("A(\"closed\"")),
        "{after:?}"
    );
    // Every frame says its link, and the second's is not the first's.
    assert_ne!(link(&seen[begun[0]]), link(&seen[begun[1]]));
    assert!(
        after
            .iter()
            .all(|frame| link(frame) == link(&seen[begun[1]])),
        "{after:?}"
    );
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_chat_with_no_localixd_that_cannot_install_one_says_why_and_how() {
    let (dir, tab, painted) = echoing("missing");
    std::fs::remove_file(dir.join("localixd")).unwrap();
    let agents = agents();
    agents.connect_on(&tab, &Some(dir.clone().into_os_string()), false);
    let frames = painted.until("\"failed\"");
    let failed = frames.last().unwrap();
    assert!(failed.contains("\"missing\":true"), "{failed}");
    assert!(failed.contains("HOME is not set"), "{failed}");
    assert!(failed.contains(crate::update::INSTALL), "{failed}");
    assert_eq!(agents.summary(), "0 linked to localixd");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn only_a_web_address_is_opened() {
    assert_eq!(
        web_address(r#"{"open":"https://dl.localix.ai"}"#),
        Some("https://dl.localix.ai/".to_string())
    );
    assert_eq!(web_address(r#"{"open":"file:///etc/passwd"}"#), None);
    assert_eq!(
        web_address(r#"{"open":"/Applications/Calculator.app"}"#),
        None
    );
    assert_eq!(web_address(r#"{"jsonrpc":"2.0","method":"open"}"#), None);
}

#[test]
fn a_begun_link_asks_its_tab_for_what_the_desk_tells_a_companion() {
    let (dir, tab, painted) = echoing("ready");
    let agents = agents();
    agents.connect_on(&tab, &Some(dir.clone().into_os_string()), false);
    painted.until("\"begun\"");
    assert_eq!(*crate::lock(&painted.asked), ["ready"]);
    let sources = serde_json::json!({"changes": {"count": 3, "folder": "app"}, "terminal": null, "commits": []});
    agents.told(&tab, &Told::Sources(&sources));
    agents.told(&tab, &Told::Editor(&Value::Null));
    let frames = crate::lock(&painted.frames).clone();
    assert!(
        frames.contains(
            &r#"A("sources",{"changes":{"count":3,"folder":"app"},"commits":[],"terminal":null})"#
                .to_string()
        ),
        "{frames:?}"
    );
    assert!(
        frames.contains(&r#"A("editor",null)"#.to_string()),
        "{frames:?}"
    );
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn the_pages_own_asks_are_answered_here_and_never_reach_localixd() {
    let (dir, tab, painted) = echoing("asks");
    std::fs::create_dir_all(dir.join("src")).unwrap();
    std::fs::write(dir.join("src/a.rs"), "").unwrap();
    let agents = agents();
    agents.connect_on(&tab, &Some(dir.clone().into_os_string()), false);
    painted.until("\"begun\"");
    let base = dir.display().to_string();
    let asked =
        json!({"llx": "exists", "id": 7, "paths": ["src/a.rs", "src", "none.rs"], "base": base});
    agents.posted(&asked.to_string(), &tab);
    let answered = painted.until("\"exists\"");
    let frame = answered
        .iter()
        .find(|frame| frame.starts_with("A(\"exists\""))
        .unwrap();
    let inside = frame
        .strip_prefix("A(\"exists\",")
        .and_then(|rest| rest.strip_suffix(')'));
    let said: Value = serde_json::from_str(inside.unwrap()).unwrap();
    let real = dir.canonicalize().unwrap();
    assert_eq!(said["id"], 7);
    assert_eq!(said["hits"]["src/a.rs"]["kind"], "file");
    assert_eq!(
        said["hits"]["src/a.rs"]["path"],
        real.join("src/a.rs").display().to_string()
    );
    assert_eq!(said["hits"]["src"]["kind"], "folder");
    assert_eq!(said["hits"]["none.rs"], Value::Null);

    let open = json!({"llx": "open", "path": "src/a.rs", "line": 12, "col": 4});
    agents.posted(&open.to_string(), &tab);
    let opened = format!("open {} Some(12) Some(4)", dir.join("src/a.rs").display());
    assert_eq!(
        *crate::lock(&painted.asked),
        ["ready".to_string(), opened.clone()]
    );
    // A web link in an answer goes where the window opens links (Settings › Open links, or the
    // person's answer), not straight to the default browser; a file's address goes nowhere.
    agents.posted(r#"{"open":"https://example.com/a?b=1"}"#, &tab);
    agents.posted(r#"{"open":"file:///etc/passwd"}"#, &tab);
    let followed = "follow https://example.com/a?b=1".to_string();
    assert_eq!(
        *crate::lock(&painted.asked),
        ["ready".to_string(), opened, followed]
    );
    // An ask the host does not know is dropped here too; localixd, which echoes all it is
    // sent, never says any of them back.
    agents.posted(r#"{"llx":"other"}"#, &tab);
    agents.posted("{\"id\":9}", &tab);
    let seen = painted.until("{\"id\":9}");
    assert!(
        seen.iter().all(|frame| !frame.contains("\"llx\"")),
        "{seen:?}"
    );
    std::fs::remove_dir_all(&dir).unwrap();
}

/// localixd's `acp` ending on purpose (0: its daemon retired after an update, or was stopped) is
/// linked again at once, the page told to open the chat it had; ending so again within moments is
/// a failure, as any other end is.
#[test]
fn an_end_on_purpose_is_linked_again_and_a_failure_is_told() {
    assert!(link_again(true, AGAIN_AFTER));
    assert!(!link_again(true, AGAIN_AFTER / 2));
    assert!(!link_again(false, AGAIN_AFTER * 2));
    let (dir, tab, painted) = echoing("failed-end");
    std::fs::write(dir.join("localixd"), "#!/bin/sh\nexit 1\n").unwrap();
    let agents = agents();
    agents.connect_on(&tab, &Some(dir.clone().into_os_string()), false);
    let frames = painted.until("\"closed\"");
    assert!(
        frames
            .last()
            .unwrap()
            .starts_with(r#"A("closed",{"crashed":true}"#),
        "{frames:?}"
    );
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_link_begun_again_says_so_to_the_page() {
    let (dir, tab, painted) = echoing("begun-again");
    let agents = agents();
    agents.connect_on(&tab, &Some(dir.clone().into_os_string()), true);
    let frames = painted.until("\"begun\"");
    assert!(
        frames.last().unwrap().contains("\"again\":true"),
        "{frames:?}"
    );
    std::fs::remove_dir_all(&dir).unwrap();
}

/// A chat's Install, for a localixd too old for it, updates the copy the app keeps at once; with
/// no newer release the page is told so (`newest`) and nothing is linked again.
#[test]
fn an_install_asked_with_no_newer_release_tells_the_page_so() {
    let (dir, tab, painted) = echoing("newest");
    let bins = dir.join("home/.localixd/bin");
    std::fs::create_dir_all(&bins).unwrap();
    std::fs::write(bins.join("localixd-0.1.0"), "").unwrap();
    let releases = dir.join("releases");
    std::fs::create_dir_all(&releases).unwrap();
    std::fs::write(releases.join("latest"), "0.1.0\n").unwrap();
    let daemon = Daemon::new(crate::update::DaemonGiven {
        home: Some(dir.join("home")),
        releases: format!("file://{}", releases.display()),
        key: String::new(),
        system: None,
        named: None,
        needs: Version(0, 1, 0),
    });
    let agents = Agents::with(no_path, Arc::new(daemon));
    agents.posted("\"update\"", &tab);
    let frames = painted.until("\"newest\"");
    assert_eq!(frames, vec!["A(\"newest\",{})".to_string()]);
    assert_eq!(agents.summary(), "0 linked to localixd");
    std::fs::remove_dir_all(&dir).unwrap();
}
