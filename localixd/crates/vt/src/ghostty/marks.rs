//! What a shell said of its commands as the core read it (OSC 133, which reaches it with the rest
//! of the output): the last step it reported (a prompt began, input began, output began, the command
//! ended and with what code).

use std::ffi::c_void;

use ghostty_vt_sys as vt;

use super::effects::set_fn;
use super::told::tell;
use super::{Core, Refused};
use crate::frame::{Said, Step};

/// What the core calls as the shell reports a step: kept in the `Heard` it was given.
unsafe extern "C" fn heard(
    _terminal: vt::Terminal,
    userdata: *mut c_void,
    event: *const vt::TerminalSemanticPrompt,
) {
    // SAFETY: the event is the library's, valid through the call; null is checked.
    let Some(event) = (unsafe { event.as_ref() }) else {
        return;
    };
    let step = match event.kind {
        // A prompt on the right, or on a command's next line, is the same prompt going on.
        vt::SemanticPromptKind::PROMPT_START
            if event.prompt_kind == vt::SemanticPromptPromptKind::PRIMARY =>
        {
            Step::Prompt
        }
        vt::SemanticPromptKind::INPUT_START => Step::Input,
        vt::SemanticPromptKind::OUTPUT_START => Step::Output,
        vt::SemanticPromptKind::COMMAND_END => {
            Step::Ended(event.has_exit_code.then_some(event.exit_code))
        }
        _ => return,
    };
    // SAFETY: the user data is the core's `Heard`.
    unsafe { tell(userdata, Said::Step(step)) };
}

/// Has the core tell its record each step the shell reports (its user data is set already).
pub(super) fn listen(core: &Core) -> Result<(), Refused> {
    let callback: vt::TerminalSemanticPromptFn = Some(heard);
    set_fn(
        core,
        vt::TerminalOption::SEMANTIC_PROMPT,
        callback.map(|f| f as *const c_void),
        "to hear the shell's marks",
    )
}
