//! The session list's hot paths, with budgets (V7): a page of `session/list` from the index of
//! 10,000 sessions the daemon made (the list the store keeps, `Boot::listed`, LXD-051), filtered
//! by a project's folder, and a client's catch-up with nothing missed. `cargo bench -p
//! localixd-core --bench index` fails when a median is over its budget.
//!
//! The budget: the core is one task for every connection (P2), so what a call costs is what
//! every other client waits. A page is asked when a person opens a project: 2 ms keeps it inside
//! a tenth of a phone's 16 ms frame with 10,000 sessions in memory, most of them in other
//! folders (the walk passes them).

use std::collections::BTreeMap;
use std::hint::black_box;
use std::process::ExitCode;
use std::time::Duration;

use localixd_bench::Bench;
use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ext::harnesses::{HarnessSource, HarnessStateKind, HarnessSummary};
use localixd_contracts::frame::{Inbound, ReqId, ToClient};
use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::store::{Listed, SessionRecord};
use localixd_contracts::stream::Cursor;
use localixd_contracts::time::Now;
use localixd_core::{Boot, ClientEvent, ConnId, Core, Effect, HarnessEntry, Input, Launch};
use serde_json::{Value, json};

const PAGE: Duration = Duration::from_millis(2);
const SESSIONS: usize = 10_000;

#[expect(
    clippy::panic,
    reason = "a bench cannot measure a fixture that does not hold"
)]
fn must<T>(value: Option<T>, what: &str) -> T {
    value.unwrap_or_else(|| panic!("the bench's fixture failed: {what}"))
}

fn alpha() -> HarnessId {
    must(HarnessId::try_from("alpha".to_owned()).ok(), "a harness id")
}

fn core() -> Core {
    let summary = HarnessSummary {
        id: alpha(),
        name: "Alpha".to_owned(),
        description: None,
        icon: None,
        state: HarnessStateKind::Ready.into(),
        source: Some(HarnessSource::Config.into()),
    };
    let launch = Launch {
        argv: vec!["alpha".to_owned()],
        env: BTreeMap::new(),
    };
    Core::new(Boot {
        version: "0.1.0".to_owned(),
        harnesses: vec![HarnessEntry {
            summary,
            launch: Some(launch),
            sessions_dir: Some("/sessions/alpha".to_owned()),
            checked: localixd_core::Checked::default(),
        }],
        default_harness: Some(alpha()),
        harness_idle_ms: localixd_core::harnesses::IDLE_MS,
        seed: 1,
        wall_ms: 1_764_288_000_000,
        access: localixd_core::access::Settings::default(),
        facts: BTreeMap::new(),
        learn_in: None,
        limits: BTreeMap::new(),
        rules: BTreeMap::new(),
        listed: listed(SESSIONS),
        leftover: Vec::new(),
        asides: Vec::new(),
    })
}

/// `count` sessions the daemon made and kept, a tenth in `/work/project`, each with its moments.
fn listed(count: usize) -> Vec<SessionRecord> {
    (0..count)
        .map(|n| {
            let cwd = if n % 10 == 0 {
                "/work/project/web".to_owned()
            } else {
                format!("/work/other-{}", n % 97)
            };
            let at = 1_764_288_000_000 + u64::try_from(n).unwrap_or(0) * 1_000;
            SessionRecord {
                id: SessionId::new(format!("s-{n}")),
                harness: alpha(),
                harness_session: format!("h-{n}"),
                cwd,
                title: None,
                kept: true,
                origin: localixd_contracts::meta::SessionOrigin::Made,
                listed: Listed {
                    auto_title: Some(format!("Session {n}")),
                    created_at: Some(at),
                    prompted_at: Some(at + 500),
                    message_at: Some(at + 900),
                },
            }
        })
        .collect()
}

fn request(req: u64, method: &str, params: Value) -> Input {
    let frame = Inbound::Request {
        req: ReqId::new(req),
        method: method.to_owned(),
        params,
    };
    Input::from_client(ConnId::new(1), frame)
}

fn reply(effect: Effect) -> Option<Value> {
    if let Effect::Client(
        _,
        ToClient::Answer {
            result: Ok(value), ..
        },
    ) = effect
    {
        Some(value.value())
    } else {
        None
    }
}

/// Exercise the whole request through the core, including access checks and JSON output.
/// Spend at most half a phone frame on a full catch-up and a page budget on a short one.
fn replay(bench: &mut Bench, core: &mut Core, now: Now, req: &mut u64) {
    *req += 1;
    let list = must(
        core.on(now, request(*req, "session/list", json!({})))
            .find_map(reply),
        "list response",
    );
    let head: Cursor = must(
        list.pointer("/_meta/ai.localix~1list/cursor")
            .and_then(|value| serde_json::from_value(value.clone()).ok()),
        "list cursor",
    );
    let params = json!({ "cursor": head });
    bench.measure("sessions/since current", PAGE, || {
        *req += 1;
        let input = request(*req, "_ai.localix/sessions/since", params.clone());
        black_box(must(
            core.on(now, input).find_map(reply),
            "successful replay",
        ));
    });
}

fn main() -> ExitCode {
    let mut bench = Bench::from_args();
    let now = Now::from_millis(1);
    let mut core = core();
    let opened = Input::Client(
        ConnId::new(1),
        ClientEvent::Opened(Box::new(DeviceGrant::owner())),
    );
    core.on(now, opened).for_each(drop);
    let init = json!({ "protocolVersion": 2, "capabilities": { "_meta": localixd_contracts::meta::advertisement() }, "info": { "name": "bench", "version": "0" } });
    core.on(now, request(1, "initialize", init)).for_each(drop);
    let mut req = 2;
    replay(&mut bench, &mut core, now, &mut req);
    bench.measure(
        "session/list of 10,000, cwd filtered (one page)",
        PAGE,
        || {
            req += 1;
            let asked = json!({ "cwd": "/work/project" });
            black_box(
                core.on(now, request(req, "session/list", black_box(asked)))
                    .count(),
            );
        },
    );

    bench.finish()
}
