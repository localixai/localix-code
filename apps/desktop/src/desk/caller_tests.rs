//! Tests of the program a call comes from: the nearest known one up a process's parents.

use super::{arguments, parent, program, program_among};

fn own() -> libc::pid_t {
    libc::pid_t::try_from(std::process::id()).unwrap()
}

#[test]
fn this_process_has_arguments_and_a_parent() {
    let read = arguments(own()).expect("this process's arguments");
    assert!(!read.is_empty());
    assert!(parent(own()).is_some_and(|parent| parent > 0));
    // The first process is nobody's child here.
    assert_eq!(parent(1), None);
}

#[test]
fn the_program_a_process_comes_from_is_the_nearest_one_known_with_its_own_folder() {
    let me = own();
    let mine = program(me).unwrap();
    // Itself when it is known, in the folder it works in; none where nothing up to the first
    // process is known.
    let here = std::env::current_dir().unwrap().canonicalize().unwrap();
    let (name, folder) = program_among(me, |name| name == mine).unwrap();
    assert_eq!(name, mine);
    assert_eq!(
        folder.and_then(|folder| folder.canonicalize().ok()),
        Some(here)
    );
    assert_eq!(program_among(me, |_| false), None);
    // Past itself to what started it.
    let above = parent(me).and_then(program).unwrap();
    let found = program_among(me, |name| name == above).map(|(name, _)| name);
    assert_eq!(found, Some(above));
}

#[test]
fn a_program_started_through_shells_is_found_from_the_one_at_the_bottom() {
    // A shell that starts a shell that starts the program: the program's pid is printed.
    let mut shell = std::process::Command::new("sh")
        .args(["-c", "sh -c 'sleep 20 & echo $!; wait'; :"])
        .stdout(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    let mut line = String::new();
    let out = shell.stdout.take().unwrap();
    std::io::BufRead::read_line(&mut std::io::BufReader::new(out), &mut line).unwrap();
    let sleeping: libc::pid_t = line.trim().parse().unwrap();
    let mine = program(own()).unwrap();

    let found = program_among(sleeping, |name| name == mine).map(|(name, _)| name);
    assert_eq!(found, Some(mine));
    // SAFETY: kill only signals the process this test started.
    unsafe { libc::kill(sleeping, libc::SIGKILL) };
    let _ = shell.kill();
    let _ = shell.wait();
}
