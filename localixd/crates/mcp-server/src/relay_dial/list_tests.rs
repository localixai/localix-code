//! The relay's list of an account's computers as read here: which fields may be missing, what a
//! Noise key that is no key costs, and which computer a call's words pick.

use super::{RelayComputer, list_computers, pick_computer};
use axum::Router;
use axum::routing::get;
use localixd_contracts::relay::RelayUrl;
use localixd_contracts::wire::base64::encode_url;
use localixd_http::Client;
use serde_json::{Value, json};
use std::time::Duration;
use tokio::net::TcpListener;

/// What is read of a relay on a loopback port that answers `list`.
async fn read(list: Value) -> Result<Vec<RelayComputer>, String> {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let answer = get(move || async move { list.to_string() });
    let router = Router::new().route("/v1/computers", answer);
    drop(tokio::spawn(
        async move { axum::serve(listener, router).await },
    ));
    let relay = RelayUrl::try_from(url).unwrap();
    list_computers(&Client::new(Duration::from_secs(5)), &relay, "token").await
}

/// A computer with `more` over the fields every one has.
fn computer(more: &Value) -> Value {
    let mut listed = json!({ "device": "d", "name": "n", "hostname": "h", "version": "1.0.0" });
    for (name, value) in more.as_object().unwrap() {
        listed[name] = value.clone();
    }
    listed
}

#[tokio::test]
async fn a_computer_is_read_with_its_key_or_without_one() {
    let on = json!({ "admission": "account", "remote": true, "online": true });
    let with = |noise: Value| {
        let mut listed = computer(&on);
        listed["noise"] = noise;
        listed
    };
    let read = read(json!([
        with(json!(encode_url(&[7; 32]))),
        with(json!(encode_url(&[7; 31]))),
        with(json!("not base64!")),
        with(Value::Null),
        computer(&on),
        computer(&json!({})),
    ]))
    .await
    .unwrap();
    let keys: Vec<Option<[u8; 32]>> = read.iter().map(|computer| computer.noise).collect();
    assert_eq!(keys, [Some([7; 32]), None, None, None, None, None]);
    let first = &read[0];
    assert_eq!(
        [&first.device, &first.name, &first.hostname, &first.version],
        ["d", "n", "h", "1.0.0"]
    );
    assert!(first.is_reachable() && first.remote);
    let bare = &read[5];
    assert!(bare.admission.is_empty() && !bare.remote && !bare.online);
}

#[tokio::test]
async fn a_list_with_a_key_that_is_no_text_or_a_nameless_computer_is_unreadable() {
    for bad in [computer(&json!({ "noise": 7 })), json!({ "device": "d" })] {
        let refused = read(json!([bad])).await.unwrap_err();
        assert!(
            refused.starts_with("unreadable relay computer list: "),
            "{refused}"
        );
    }
}

const LISTED: &str = "aaaaaaaa1111111111111111aaaaaaaa";
const REMOVED: &str = "bbbbbbbb2222222222222222bbbbbbbb";

fn listed(name: &str, hostname: &str) -> RelayComputer {
    RelayComputer {
        device: LISTED.to_owned(),
        name: name.to_owned(),
        hostname: hostname.to_owned(),
        version: "0.0.0".to_owned(),
        admission: "account".to_owned(),
        remote: true,
        online: true,
        noise: None,
    }
}

/// A computer the account no longer lists is not another one that gives its id as its name or
/// host name.
#[test]
fn a_device_id_is_no_computer_that_only_says_it_of_itself() {
    for wanted in [REMOVED.to_owned(), REMOVED.to_uppercase()] {
        for computer in [listed("mini", REMOVED), listed(REMOVED, "mini.local")] {
            let refused = pick_computer(&wanted, &[computer]).unwrap_err();
            assert!(refused.contains("no computer matches"), "{refused}");
        }
    }
}

#[test]
fn a_computer_is_picked_by_its_id_a_start_of_it_its_name_or_its_host_name() {
    let computers = [listed("mini", "mini.local")];
    for wanted in [LISTED, "aaaaaaaa1", "Mini", "MINI.local"] {
        let picked = pick_computer(wanted, &computers).unwrap();
        assert_eq!(picked.device, LISTED, "{wanted}");
    }
}
