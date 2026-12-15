//! Unit tests of the machines' list: every field, in the shape the daemon reads.

use super::machines_json;
use relay_domain::{DeviceId, Hello, MachineView};

#[test]
fn the_list_holds_every_field_of_each_machine() {
    let view = MachineView {
        device: DeviceId::parse("34750f98bd59fcfc946da45aaabe933b").unwrap(),
        hello: Hello::new("Desk", "desk.local", "0.9.0", [0; 32]).unwrap(),
        since: 1_765_000_000,
    };
    assert_eq!(
        machines_json(&[view]),
        concat!(
            r#"[{"device":"34750f98bd59fcfc946da45aaabe933b","hostname":"desk.local","#,
            r#""name":"Desk","noise":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA","#,
            r#""since":1765000000,"version":"0.9.0"}]"#
        )
    );
    assert_eq!(machines_json(&[]), "[]");
}
