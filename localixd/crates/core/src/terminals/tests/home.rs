//! Where a terminal opened with no folder starts: in the person's home the composition root gave
//! the core as data, never in a variable of the environment its program is given (R6: the core
//! names no system's variables).

use std::collections::BTreeMap;

use localixd_contracts::frame::ReqId;
use serde_json::json;

use super::super::Call;
use super::rig::Rig;
use crate::ConnId;
use crate::effect::Effect;
use crate::harnesses::Launch;
use crate::io::ReadCall;
use crate::machine::{Caller, Machine as _};
use crate::route::{Family as _, Parsed};
use crate::terminals::{Marks, Shell};

/// A rig whose shell's environment names a home of its own.
fn rig() -> Rig {
    let mut rig = Rig::new();
    rig.terminals.run_shell(Some(Shell {
        login: Launch {
            argv: vec!["shell".to_owned()],
            env: BTreeMap::from([("HOME".to_owned(), "/from/the/environment".to_owned())]),
        },
        marks: Marks::default(),
        command: Launch {
            argv: vec!["sh".to_owned(), "-c".to_owned()],
            env: BTreeMap::new(),
        },
        locale: None,
    }));
    rig
}

/// Opens a shell terminal with no folder from connection 1, nothing settled: the folder whose
/// real path is asked, none when it was not asked.
fn folder_asked(rig: &mut Rig) -> Option<String> {
    let params = json!({"source": {"kind": "shell"}, "cols": 20, "rows": 5});
    let Parsed::Mine(Ok(call)) = Call::parse("_ai.localix/terminals/open", params) else {
        panic!("open does not parse");
    };
    let from = Caller {
        conn: ConnId::new(1),
        req: ReqId::new(1),
    };
    rig.terminals.call(&mut rig.world, from, call);
    rig.world.out.iter().find_map(|effect| {
        if let Effect::Read(_, ReadCall::Folder(folder)) = effect {
            Some(folder.clone())
        } else {
            None
        }
    })
}

#[test]
fn a_terminal_with_no_folder_starts_in_the_home_given() {
    let mut rig = rig();
    rig.terminals.start_in(Some("/person".to_owned()));
    assert_eq!(folder_asked(&mut rig).as_deref(), Some("/person"));
}

#[test]
fn with_no_home_given_it_is_refused_whatever_the_environment_says() {
    let mut rig = rig();
    assert_eq!(folder_asked(&mut rig), None);
    assert_eq!(
        rig.settle(),
        vec![Err(-32602)],
        "no home is known: name a folder"
    );
}
