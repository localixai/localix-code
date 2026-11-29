//! Where localixd is looked for: the login shell's PATH and the app's, then where its install puts it.

use super::*;

#[test]
fn localixd_is_found_on_the_paths_in_order_then_in_local_bin() {
    let root = std::env::temp_dir().join(format!("llxterm-localixd-{}", std::process::id()));
    let home = root.join("home");
    let bin = home.join(".local/bin");
    let login = root.join("login");
    std::fs::create_dir_all(&bin).unwrap();
    std::fs::create_dir_all(&login).unwrap();
    let paths = [
        Some(login.clone().into_os_string()),
        Some(OsString::from("/nowhere")),
    ];
    assert_eq!(find_localixd(&paths, Some(&home)), None);
    std::fs::write(bin.join("localixd"), "").unwrap();
    assert_eq!(
        find_localixd(&paths, Some(&home)),
        Some(bin.join("localixd").into_os_string())
    );
    std::fs::write(login.join("localixd"), "").unwrap();
    assert_eq!(
        find_localixd(&paths, Some(&home)),
        Some(login.join("localixd").into_os_string())
    );
    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn only_a_web_address_is_opened() {
    assert_eq!(
        web_address(r#"{"open":"https://dl.localix.ai"}"#),
        Some("https://dl.localix.ai/".to_string())
    );
    assert_eq!(web_address(r#"{"open":"file:///etc/passwd"}"#), None);
    assert_eq!(
        web_address(r#"{"open":"/Applications/Calculator.app"}"#),
        None
    );
    assert_eq!(web_address(r#"{"jsonrpc":"2.0","method":"open"}"#), None);
}
