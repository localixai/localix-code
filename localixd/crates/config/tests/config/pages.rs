//! The pages' own port (`[listen] local`, localixd `docs/link.md`, "The same stream on this
//! machine"): while no TCP port is set by the file or a flag, `serve` listens on
//! `127.0.0.1:7787` for pages' own streams alone, unless `local = false`; the key is printed only
//! when it is off.

use localixd_config::daemon::{DaemonSettings, Listen, ListenFlags, Tcp};

fn listen(text: &str) -> Listen {
    DaemonSettings::parse(text).unwrap().listen
}

#[test]
fn pages_have_their_own_loopback_port_while_no_tcp_is_set() {
    let none = Listen::default().decide(&ListenFlags::default()).unwrap();
    assert_eq!(none.local, Some(Tcp::try_from("127.0.0.1:7787").unwrap()));
    let set = listen("[listen]\ntcp = \"127.0.0.1:9000\"\n");
    assert_eq!(set.decide(&ListenFlags::default()).unwrap().local, None);
    let flagged = ListenFlags {
        tcp: Some(Tcp::try_from("127.0.0.1:9001").unwrap()),
        ..ListenFlags::default()
    };
    assert_eq!(Listen::default().decide(&flagged).unwrap().local, None);
    let off = listen("[listen]\nlocal = false\n");
    assert_eq!(off.decide(&ListenFlags::default()).unwrap().local, None);
    let printed = DaemonSettings::parse("[listen]\nlocal = false\n")
        .unwrap()
        .print()
        .unwrap();
    assert!(printed.contains("local = false"), "{printed}");
    let default = DaemonSettings::parse("").unwrap().print().unwrap();
    assert!(!default.contains("local"), "{default}");
}
