//! The machine's browser as a program on this machine meets it with no browser connected
//! (docs/protocol.md "`_ai.localix/browser/serve` and `browser/call`"): a call is refused with
//! `-32012` and its reason, `no_browser`, held to the contract's `x-errors`; and `local`, which
//! calls the browser, may not serve it (`-32003`). The relay itself, with the extension's
//! connection, is in `tests/listen/browser.rs` and the core's `tests/browser.rs`.

use localixd_conformance::{Daemon, Outcome, ensure};
use serde_json::json;

/// No browser served: a call refused saying so, and a `local` serve refused.
pub(crate) fn browser_call_without_one_refused(daemon: &mut Daemon) -> Outcome {
    let info = json!({ "name": "localixd-conformance", "version": "0" });
    let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
    let init = json!({ "protocolVersion": 2, "capabilities": capabilities, "info": info });
    let answer = daemon.request("initialize", &init)?;
    let offered = &answer["result"]["_meta"]["ai.localix/daemon"]["browser"];
    ensure(*offered == true, || format!("browser offered: {answer}"))?;
    let call = json!({ "method": "tools/call", "params": { "name": "tabs" } });
    let refused = daemon.request("_ai.localix/browser/call", &call)?;
    ensure(refused["error"]["code"] == -32012, || format!("{refused}"))?;
    ensure(
        refused["error"]["data"] == json!({ "reason": "no_browser" }),
        || format!("{refused}"),
    )?;
    let serve = json!({ "serverId": "srv-1" });
    let refused = daemon.request("_ai.localix/browser/serve", &serve)?;
    ensure(refused["error"]["code"] == -32003, || format!("{refused}"))
}
