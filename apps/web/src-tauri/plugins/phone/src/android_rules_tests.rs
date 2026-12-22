//! What the Kotlin side must do before it acts for the person, held by its source: nothing here
//! runs Android, so a rule is read where the code decides it.

#![allow(clippy::panic)]

use std::fs;
use std::path::Path;

/// The text of a file of the Kotlin side.
fn kotlin(file: &str) -> String {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("android/src/main/java")
        .join(file);
    fs::read_to_string(&path).unwrap_or_else(|error| panic!("{}: {error}", path.display()))
}

/// The body of the function `opening` starts, by its braces.
fn body<'a>(text: &'a str, opening: &str) -> &'a str {
    let Some(at) = text.find(opening) else {
        panic!("no `{opening}`");
    };
    let mut depth = 0;
    for (end, letter) in text[at..].char_indices() {
        match letter {
            '{' => depth += 1,
            '}' if depth == 1 => return &text[at..=at + end],
            '}' => depth -= 1,
            _ => {}
        }
    }
    panic!("`{opening}` has no end");
}

/// Any app may open the activity with extras of its own, so an answer never comes from them: an
/// activity's intent names a notice, and an answer kept for it is the app's own record.
#[test]
fn an_activity_intent_carries_no_answer() {
    let notices = kotlin("Notices.kt");
    let heard = body(&notices, "fun handleIntent(");
    assert!(
        !heard.contains("NoticeAnswers.read("),
        "an activity's intent is read as an answer: {heard}"
    );
    assert!(heard.contains("KeptAnswers.take("), "{heard}");
    let kept = body(&notices, "fun keepUnsent(");
    assert!(
        kept.contains("KeptAnswers.keep("),
        "an answer travels in an intent: {kept}"
    );
    assert!(body(&notices, "fun clearEarlier(").contains("KeptAnswers.forget("));
}

/// Android before 12 does not know that a notice's button asks for the unlock, so the receiver
/// asks whether the phone is locked before an answer that makes an agent act goes on.
#[test]
fn an_answer_that_acts_waits_for_the_unlock_on_an_older_android() {
    let answers = kotlin("NoticeAnswers.kt");
    let heard = body(&answers, "override fun onReceive(");
    let (Some(asked), Some(given)) = (
        heard.find("NoticeAnswers.mayAct("),
        heard.find("Notices.answered("),
    ) else {
        panic!("the lock is not asked about: {heard}");
    };
    assert!(asked < given, "asked too late: {heard}");
    assert!(
        heard.contains("isDeviceLocked") && heard[..given].contains("Notices.keepUnsent("),
        "{heard}"
    );
    let rule = body(&answers, "fun mayAct(");
    for part in ["Build.VERSION_CODES.S", "REFUSE", "!locked"] {
        assert!(rule.contains(part), "{part}: {rule}");
    }
}

/// A file's address may name a user before its provider (`0@provider`), which Android takes off:
/// whose file it is, is read after the last `@`, and never from the address as written.
#[test]
fn a_share_reads_whose_file_it_is_past_the_user() {
    let shared = kotlin("SharedIn.kt");
    let read = body(&shared, "private fun whole(");
    assert!(
        !read.contains(".startsWith("),
        "the address is read as written: {read}"
    );
    assert!(read.contains("require(anothersFile("), "{read}");
    let files = kotlin("AnothersFile.kt");
    let rule = body(&files, "fun anothersFile(");
    for part in [
        "SCHEME_CONTENT",
        "substringAfterLast('@')",
        "startsWith(packageName",
    ] {
        assert!(rule.contains(part), "{part}: {rule}");
    }
}

/// Any app may answer the picker a page's file field opens, so what it answers with goes to the
/// page only when it is another app's file.
#[test]
fn a_page_gets_only_another_apps_files() {
    let asks = kotlin("PageAsks.kt");
    let picked = body(&asks, "fun files(");
    let answered = &picked[picked.find("parseResult(").unwrap_or_default()..];
    assert!(
        answered.contains("?.filter { anothersFile(it.scheme, it.authority, activity.packageName)"),
        "the page gets what came back as it is: {answered}"
    );
}

/// The address shown is the one sign of where a page is from. In the small window a page opened, an
/// address that was only asked for may stand over words the opener wrote: it is never told as the
/// window's own.
#[test]
fn a_small_window_is_named_by_what_it_loaded_alone() {
    let view = kotlin("PageView.kt");
    let facts = body(&view, "private fun facts(");
    assert!(
        facts.contains("shownUrl(top.url, going, small != null)") && !facts.contains("?: going"),
        "the address asked for is told as the window's: {facts}"
    );
    let shown = kotlin("ShownUrl.kt");
    let rule = body(&shown, "fun shownUrl(");
    assert!(rule.contains("if (small) \"about:blank\""), "{rule}");
}

/// Every file of the Kotlin side: its name and its text.
fn all() -> Vec<(String, String)> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("android/src/main/java");
    let entries = fs::read_dir(&dir).unwrap_or_else(|error| panic!("{}: {error}", dir.display()));
    entries
        .filter_map(Result::ok)
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .map(|name| (name.clone(), kotlin(&name)))
        .collect()
}

/// Each press of the notice's Stop goes to the Rust side, which alone knows what runs: a press
/// waits for no call of Rust's, and never takes the service down while programs still end. Only a
/// service that keeps nothing (a press started it anew) ends itself.
#[test]
fn a_press_of_stop_is_told_and_lets_nothing_go() {
    let service = kotlin("KeepAliveService.kt");
    let started = body(&service, "override fun onStartCommand(");
    let press = body(started, "if (intent?.action == STOP) {");
    assert!(press.contains("stops?.send("), "a press is lost: {press}");
    assert!(!press.contains("hold("), "a press lets it go: {press}");
    assert!(
        press.contains("if (kept().none) stopSelf(startId)"),
        "{press}"
    );
    let set: usize = all()
        .iter()
        .map(|(_, text)| text.matches("KeepAliveService.stops = ").count())
        .sum();
    assert_eq!(set, 1, "Rust's channel is set once and never dropped");
}

/// What the servers' notice says and offers is Rust's to know (`local::live`'s `notice`).
#[test]
fn the_servers_notice_says_what_rust_tells() {
    let service = kotlin("KeepAliveService.kt");
    let drawn = body(&service, "private fun serverNotice(");
    assert!(
        drawn.contains("if (servers.stop)") && drawn.contains("servers.detail"),
        "{drawn}"
    );
    assert!(!service.contains("Your agents keep working"), "{drawn}");
}

/// The updater waits on its calls to Android's installer: an activity that goes answers them.
#[test]
fn an_installer_that_closes_answers_who_waits() {
    let installer = kotlin("AppInstaller.kt");
    let close = body(&installer, "fun close(");
    for call in ["waiting?.reject(", "after?.reject("] {
        assert!(close.contains(call), "{call}: {close}");
    }
    let wait = body(&installer, "fun waitAfter(");
    assert!(wait.contains("invoke.reject("), "{wait}");
}

/// Android 7 and later refuses a `file://` address in an intent to another app, so a saved file is
/// given by the app's provider, which must know every folder a file is saved in.
#[test]
fn a_saved_file_goes_to_other_apps_by_the_provider() {
    for (name, text) in all() {
        assert!(!text.contains("Uri.fromFile("), "{name}");
    }
    let downloads = kotlin("Downloads.kt");
    assert!(body(&downloads, "fun finish(").contains("FileProvider.getUriForFile("));
    let saved = body(&downloads, "private fun openLegacy(");
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../gen/android/app/src/main");
    let read = |file: &str| fs::read_to_string(app.join(file)).unwrap_or_default();
    let paths = read("res/xml/file_paths.xml");
    // The public Downloads and the app's own there, then the app's files when there is none.
    for (folder, path) in [
        (
            "getExternalStoragePublicDirectory",
            "<external-path name=\"my_images\" path=\".\"",
        ),
        (
            "getExternalFilesDir",
            "<external-path name=\"my_images\" path=\".\"",
        ),
        (
            "filesDir",
            "<files-path name=\"downloads\" path=\"Localix Code/\"",
        ),
    ] {
        assert!(saved.contains(folder), "{folder}: {saved}");
        assert!(paths.contains(path), "{folder}: {paths}");
    }
    assert!(read("AndroidManifest.xml").contains("\"${applicationId}.fileprovider\""));
}

/// The phone's own cut of a long name keeps the extension, as the Mac's does.
#[test]
fn a_long_name_is_cut_before_its_extension() {
    let downloads = kotlin("Downloads.kt");
    let clean = body(&downloads, "fun sanitizeName(");
    assert!(
        clean.contains("shorten(") && !clean.contains("take("),
        "{clean}"
    );
    assert!(body(&downloads, "fun shorten(").contains("splitName("));
}
