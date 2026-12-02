//! Things let go over the terminal's view (macOS): files, from the Finder, a screenshot's
//! thumbnail or any app, are pasted as their paths (`dropped`); text dragged from a page or an
//! editor is pasted as it is. The view says it takes a drag only when it holds either, and
//! takes none under the window's dialog.

use std::path::PathBuf;

use objc2::rc::Retained;
use objc2::runtime::{AnyObject, Bool};
use objc2::{class, msg_send};
use objc2_foundation::{NSArray, NSString};

use super::events;
use super::view::TermView;
use crate::browser::term_view::dropped;

/// The pasteboard types the view is a destination of: a file's URL and plain text.
const FILE_URL: &str = "public.file-url";
const PLAIN: &str = "public.utf8-plain-text";

/// NSDragOperationNone and NSDragOperationCopy.
const NONE: usize = 0;
const COPY: usize = 1;

/// The view made a destination of files and text dragged over it.
pub(super) fn register(view: &TermView) {
    let types =
        NSArray::from_retained_slice(&[NSString::from_str(FILE_URL), NSString::from_str(PLAIN)]);
    // SAFETY: an NSView takes the pasteboard types it is a destination of, an NSArray of them.
    let _: () = unsafe { msg_send![view, registerForDraggedTypes: &*types] };
}

/// What the view does with the drag `info` over it: a copy when it holds files or text.
pub(super) fn offered(view: &TermView, info: &AnyObject) -> usize {
    if events::surface(view).is_none() {
        return NONE;
    }
    match what(info) {
        Some(_) => COPY,
        None => NONE,
    }
}

/// The drag `info` let go over the view: what it holds pasted into the terminal.
pub(super) fn taken(view: &TermView, info: &AnyObject) -> bool {
    let (Some(surface), Some(text)) = (events::surface(view), what(info)) else {
        return false;
    };
    surface.paste(&text);
    true
}

/// The text a drag pastes: the paths of its files, or else its plain text.
fn what(info: &AnyObject) -> Option<String> {
    // SAFETY: a dragging info answers its pasteboard.
    let board: Option<Retained<AnyObject>> = unsafe { msg_send![info, draggingPasteboard] };
    let board = board?;
    let files = files(&board);
    if !files.is_empty() {
        return Some(dropped::typed(&files));
    }
    let plain = NSString::from_str(PLAIN);
    // SAFETY: a pasteboard answers its string of a type, or nil.
    let text: Option<Retained<NSString>> = unsafe { msg_send![&*board, stringForType: &*plain] };
    text.map(|text| text.to_string())
        .filter(|text| !text.is_empty())
}

/// The paths of the files on `board`, in the order they were dragged.
fn files(board: &AnyObject) -> Vec<PathBuf> {
    let classes = NSArray::from_retained_slice(&[class_object()]);
    // SAFETY: NSDictionary answers an empty dictionary, retained.
    let options: Retained<AnyObject> = unsafe { msg_send![class!(NSDictionary), dictionary] };
    // SAFETY: a pasteboard answers the objects of those classes it can read, or nil.
    let urls: Option<Retained<NSArray<AnyObject>>> =
        unsafe { msg_send![board, readObjectsForClasses: &*classes, options: &*options] };
    let Some(urls) = urls else {
        return Vec::new();
    };
    urls.iter()
        .filter_map(|url| {
            // SAFETY: an NSURL answers whether it is a file's.
            let file: Bool = unsafe { msg_send![&*url, isFileURL] };
            // SAFETY: and its path, or nil.
            let path: Option<Retained<NSString>> = unsafe { msg_send![&*url, path] };
            file.as_bool()
                .then_some(path?)
                .map(|path| PathBuf::from(path.to_string()))
        })
        .collect()
}

/// The class NSURL as an object, to ask a pasteboard for its URLs.
fn class_object() -> Retained<AnyObject> {
    // SAFETY: a class answers itself, retained, as an object.
    unsafe { msg_send![class!(NSURL), self] }
}
