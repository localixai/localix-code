//! Open Folder… on this Mac: the system's own panel for choosing a folder (an `NSOpenPanel` that
//! takes one folder and no files, and offers New Folder), run as the app's modal. A command
//! without `async` runs on the main thread, where AppKit makes its panels. The page asks it only
//! where the folders are this Mac's (`OnDisk`, `this-computer-window.tsx`); the folder chosen
//! opens as a project, as one found by the page's own folder browser does. Cancelled: none.

use objc2::MainThreadMarker;
use objc2_app_kit::{NSModalResponseOK, NSOpenPanel};
use objc2_foundation::NSString;

/// The folder the person chose in the system's panel, as a path; none when they cancelled.
#[tauri::command]
pub(crate) fn pick_folder(title: String) -> Result<Option<String>, String> {
    let main = MainThreadMarker::new().ok_or("the folder panel opens on the main thread only")?;
    let panel = NSOpenPanel::openPanel(main);
    panel.setCanChooseDirectories(true);
    panel.setCanChooseFiles(false);
    panel.setAllowsMultipleSelection(false);
    panel.setCanCreateDirectories(true);
    panel.setMessage(Some(&NSString::from_str(&title)));
    panel.setPrompt(Some(&NSString::from_str("Open")));
    if panel.runModal() != NSModalResponseOK {
        return Ok(None);
    }
    Ok(panel
        .URL()
        .and_then(|url| url.path())
        .map(|path| path.to_string()))
}
