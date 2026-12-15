//! LXD-043 B4: using the computer has one door. Only the core's computer family asks the
//! machine's component anything (`Effect::Computer`), so no other call (a terminal, an MCP
//! message, a file or git call, a plain request on the local socket) reaches it; the port's asks
//! are a permit begun and a permit ended, and nothing in working code names an unlock.

use super::{LAYERS, working_code};

/// The one home of the asks of the machine's component.
const HOME: &str = "core/src/computer";

/// `Effect::Computer` is made only in the computer family, and nowhere is an unlock asked.
#[test]
fn only_the_computer_family_asks_the_component_and_nothing_unlocks() {
    for (dir, _) in LAYERS {
        for (path, code) in working_code(dir) {
            let shown = path.to_string_lossy();
            let asks = code.contains("Effect::Computer(") && !code.contains("Effect::Computer(_)");
            let home = shown.contains(HOME);
            // The shell receives the asks to hand them to the component: it may match them.
            let shell = shown.contains("localixd/src/adapters");
            assert!(
                !asks || home || shell,
                "{shown} asks the machine's component"
            );
            for word in ["Unlock {", "Unlock(", "fn unlock", "computer/unlock"] {
                assert!(!code.contains(word), "{shown} names an unlock: {word}");
            }
        }
    }
}
