//! What a program tells its terminal beyond the screen, heard as the core reads it and kept in
//! order until the daemon asks (`Engine::said`): its title (OSC 0, 2), its folder (OSC 7 and the
//! like), a note for the person (OSC 9, 777), its status (OSC 7501: with this callback set the
//! core answers a program that asks whether the terminal reads them), a full reset; a copy, the
//! bell (`clip.rs`) and its shell's steps (`marks.rs`) join the same queue. The callbacks only
//! record, on the thread that feeds the core, and copy every string they are lent.

use std::ffi::c_void;

use ghostty_vt_sys as vt;

use super::effects::{heard, set_fn};
use super::{Core, Refused};
use crate::frame::{Needs, Notice, SAID_MOST, Said, Status, StatusState, words};

/// What the program said since the daemon last asked, in order, at most [`SAID_MOST`].
#[derive(Debug, Default)]
pub(super) struct Told {
    said: Vec<Said>,
}

impl Told {
    /// Keeps `said`: a title, a folder, a bell or a copy in place of the one kept before it; any
    /// other while there is room.
    pub(super) fn push(&mut self, said: Said) {
        let once = |kept: &Said| {
            matches!(
                (kept, &said),
                (Said::Title(_), Said::Title(_))
                    | (Said::Cwd(_), Said::Cwd(_))
                    | (Said::Bell, Said::Bell)
                    | (Said::Copied(_), Said::Copied(_))
            )
        };
        self.said.retain(|kept| !once(kept));
        if self.said.len() < SAID_MOST {
            self.said.push(said);
        }
    }
}

/// The text of a string the library lends, as words; empty for none.
fn lent(string: vt::String) -> String {
    if string.ptr.is_null() || string.len == 0 {
        return String::new();
    }
    // SAFETY: the library's bytes, `len` of them, borrowed through the callback.
    let bytes = unsafe { std::slice::from_raw_parts(string.ptr, string.len) };
    words(&String::from_utf8_lossy(bytes))
}

/// The terminal's `data`, a string, as words.
fn text_of(term: vt::Terminal, data: vt::TerminalData::Type) -> String {
    lent(super::get_of::<vt::String>(term, data))
}

/// Keeps `said` in the record behind `userdata`.
///
/// # Safety
/// `userdata` is null or the core's `Heard`, alive through the call.
unsafe fn tell(userdata: *mut c_void, said: Said) {
    // SAFETY: as the caller says.
    if let Some(heard) = unsafe { heard(userdata) } {
        heard.told.borrow_mut().push(said);
    }
}

unsafe extern "C" fn titled(term: vt::Terminal, userdata: *mut c_void) {
    let title = text_of(term, vt::TerminalData::TITLE);
    // SAFETY: the user data is the core's `Heard`.
    unsafe { tell(userdata, Said::Title(title)) };
}

unsafe extern "C" fn moved(term: vt::Terminal, userdata: *mut c_void) {
    let folder = text_of(term, vt::TerminalData::PWD);
    // SAFETY: the user data is the core's `Heard`.
    unsafe { tell(userdata, Said::Cwd(folder)) };
}

unsafe extern "C" fn noted(
    _term: vt::Terminal,
    userdata: *mut c_void,
    note: *const vt::TerminalDesktopNotification,
) {
    // SAFETY: the library's note, alive through the call; null is checked.
    let Some(note) = (unsafe { note.as_ref() }) else {
        return;
    };
    let notice = Notice {
        title: lent(note.title),
        body: lent(note.body),
    };
    if notice.title.is_empty() && notice.body.is_empty() {
        return;
    }
    // SAFETY: the user data is the core's `Heard`.
    unsafe { tell(userdata, Said::Notice(notice)) };
}

unsafe extern "C" fn reported(
    _term: vt::Terminal,
    userdata: *mut c_void,
    report: *const vt::TerminalProgramStatus,
) {
    // SAFETY: the library's report, alive through the call; null is checked.
    let Some(report) = (unsafe { report.as_ref() }) else {
        return;
    };
    let state = match report.state {
        vt::ProgramStatusState::WORKING => StatusState::Working,
        vt::ProgramStatusState::DONE => StatusState::Done,
        vt::ProgramStatusState::BLOCKED => StatusState::Blocked,
        vt::ProgramStatusState::ERROR => StatusState::Error,
        vt::ProgramStatusState::CLEAR => StatusState::Clear,
        _ => StatusState::Idle,
    };
    let needs = match report.kind {
        vt::ProgramStatusKind::PERMISSION => Some(Needs::Permission),
        vt::ProgramStatusKind::QUESTION => Some(Needs::Question),
        vt::ProgramStatusKind::AUTH => Some(Needs::Auth),
        _ => None,
    };
    let status = Status {
        id: lent(report.id),
        state,
        needs,
        progress: u8::try_from(report.progress).ok().filter(|at| *at <= 100),
        app: lent(report.app),
        title: lent(report.title),
        message: lent(report.message),
    };
    // SAFETY: the user data is the core's `Heard`.
    unsafe { tell(userdata, Said::Status(status)) };
}

unsafe extern "C" fn reset(_term: vt::Terminal, userdata: *mut c_void) {
    // SAFETY: the user data is the core's `Heard`.
    unsafe { tell(userdata, Said::Reset) };
}

/// Has the core tell the record a program's title, folder, notes, statuses and resets.
pub(super) fn listen(core: &Core) -> Result<(), Refused> {
    let title: vt::TerminalTitleChangedFn = Some(titled);
    let folder: vt::TerminalPwdChangedFn = Some(moved);
    let note: vt::TerminalDesktopNotificationFn = Some(noted);
    let status: vt::TerminalProgramStatusFn = Some(reported);
    let resets: vt::TerminalResetFn = Some(reset);
    let callbacks = [
        (
            vt::TerminalOption::TITLE_CHANGED,
            title.map(|f| f as *const c_void),
        ),
        (
            vt::TerminalOption::PWD_CHANGED,
            folder.map(|f| f as *const c_void),
        ),
        (
            vt::TerminalOption::DESKTOP_NOTIFICATION,
            note.map(|f| f as *const c_void),
        ),
        (
            vt::TerminalOption::PROGRAM_STATUS,
            status.map(|f| f as *const c_void),
        ),
        (
            vt::TerminalOption::RESET,
            resets.map(|f| f as *const c_void),
        ),
    ];
    let set = (callbacks.into_iter())
        .all(|(option, callback)| set_fn(core, option, callback.unwrap_or(std::ptr::null())));
    if set {
        Ok(())
    } else {
        Err(Refused {
            what: "to tell what a program says beyond its screen",
        })
    }
}

impl Core {
    /// What the program told its terminal since this was last asked, in order.
    pub(crate) fn said(&mut self) -> Vec<Said> {
        (self.heard()).map_or_default(|heard| std::mem::take(&mut heard.told.borrow_mut().said))
    }
}

#[cfg(test)]
#[path = "told_tests.rs"]
mod tests;
