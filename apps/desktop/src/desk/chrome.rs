//! The agents' browser is the person's Chrome, reached through Localix Code for Chrome: a call
//! of the `window` tool on a page (`open` with kind `browser`, anything on a `w…` tab, the pages
//! in `list`) is made there as one MCP `tools/call` of its `window` tool, carried by localixd
//! (`terminal::daemon::Client::browser_call`), and Chrome's answer is the tool's: its text and
//! its picture. The pages live in Chrome, in tabs the extension names and groups: the desk keeps
//! no state of them.
//!
//! When Chrome is not reached the tool still answers: the agent is told what is missing and to
//! tell the person, and every chat offers the person the extension over its composer from then on
//! in the run (chat_tips.rs); reached, the offer goes.

use base64::Engine as _;
use serde_json::{Value, json};

use super::args::text;
use super::{Call, Desk, Failure, Output};
use crate::browser::{CHROME_PAGE, Shot};
use crate::terminal::daemon::Unreached;

/// How a test build reaches Chrome: a stand-in the test gives, else no Chrome at all, never the
/// person's own localixd.
pub(super) type Reach = Box<dyn Fn(&Value) -> Result<Value, Unreached> + Send + Sync>;

impl Desk {
    /// The agent's `input` to the `window` tool, made in Chrome: what Chrome answered.
    pub(super) fn in_chrome(&self, input: &Value) -> Result<Output, Failure> {
        let params = json!({ "name": "window", "arguments": input });
        match self.chrome_call(&params) {
            Ok(result) => {
                self.withdraw_tip(super::chat_tips::CHROME.id);
                answered(&result)
            }
            Err(unreached) => Err(self.unreached(&unreached).into()),
        }
    }

    /// A page opened in Chrome as `spec` asks: an address, or a project's file at the address
    /// the app serves it at.
    pub(super) fn open_in_chrome(&self, call: &Call, spec: &Value) -> Result<Output, Failure> {
        let mut input = json!({ "action": "open", "kind": "browser" });
        if let Some(url) = text(spec, "url") {
            input["url"] = Value::String(self.address(call, url)?);
        }
        self.in_chrome(&input)
    }

    /// `args` of an `interact` on a page, made in Chrome: an address it names, a project's file
    /// among them, is the one Chrome can load.
    pub(super) fn interact_in_chrome(&self, call: &Call, args: &Value) -> Result<Output, Failure> {
        let mut input = args.clone();
        if let Some(url) = text(args, "url") {
            input["url"] = Value::String(self.address(call, url)?);
        }
        self.in_chrome(&input)
    }

    /// Chrome's pages as its `list` says them, when Chrome is reached; nothing else is told of
    /// a list, and nothing offered to the person.
    pub(super) fn chrome_list(&self) -> Option<String> {
        let params = json!({ "name": "window", "arguments": { "action": "list" } });
        let result = self.chrome_call(&params).ok()?;
        let listed = answered(&result).ok()?.report;
        (!listed.trim().is_empty()).then_some(listed)
    }

    /// Where `url` opens in Chrome: a file of the project at the address it is served at on
    /// this machine, else the web address.
    fn address(&self, call: &Call, url: &str) -> Result<String, String> {
        match self.served.address(&call.project.path, call.cwd, url)? {
            Some(served) => Ok(served),
            None => web_address(url),
        }
    }

    /// The test's stand-in reaches Chrome from now on (a test build).
    #[cfg(feature = "test-server")]
    pub fn reach_chrome_by(&self, reach: Reach) {
        let _ = self.chrome.set(reach);
    }

    fn chrome_call(&self, params: &Value) -> Result<Value, Unreached> {
        if cfg!(feature = "test-server") {
            return match self.chrome.get() {
                Some(reach) => reach(params),
                None => Err(Unreached::NoBrowser),
            };
        }
        let client = super::term::daemon_client()
            .ok_or_else(|| Unreached::Failed("localixd's folder is not known".into()))?;
        client.browser_call("tools/call", params)
    }

    /// What the agent is told when Chrome was not reached; the chats offer the extension when
    /// that is what is missing.
    fn unreached(&self, unreached: &Unreached) -> String {
        if matches!(unreached, Unreached::NoBrowser | Unreached::OldDaemon) {
            self.offer_tip(super::chat_tips::CHROME);
        }
        spoken(unreached)
    }
}

/// What the agent reads when Chrome was not reached: what is missing, what makes it work, and to
/// tell the person, who installs it.
pub(super) fn spoken(unreached: &Unreached) -> String {
    match unreached {
        Unreached::NoBrowser => format!(
            "Localix Code for Chrome is not connected: Chrome is closed, or the extension is not \
             installed. Web pages open in the person's Chrome through it: install it from \
             {CHROME_PAGE} and open Chrome, then try again. Tell the person."
        ),
        Unreached::OldDaemon => format!(
            "The localixd that runs is too old to reach Chrome: update localixd (Localix Code's \
             Settings, localixd), install Localix Code for Chrome from {CHROME_PAGE} and open \
             Chrome, then try again. Tell the person."
        ),
        Unreached::Failed(why) => format!("Chrome was not reached: {why}."),
    }
}

/// An MCP `tools/call` result as the tool's answer: its texts, in order, the report; its first
/// JPEG the picture; an error result the call's failure, in Chrome's words.
pub(super) fn answered(result: &Value) -> Result<Output, Failure> {
    let content = (result.get("content").and_then(Value::as_array)).map_or(&[][..], Vec::as_slice);
    let mut texts: Vec<String> = vec![];
    let mut shot = None;
    for part in content {
        match text(part, "type") {
            Some("text") => texts.extend(text(part, "text").map(str::to_owned)),
            Some("image") if shot.is_none() => match picture(part) {
                Ok(taken) => shot = Some(taken),
                Err(why) => texts.push(why),
            },
            _ => {}
        }
    }
    let report = texts.join("\n\n");
    if result.get("isError").and_then(Value::as_bool) == Some(true) {
        return Err(report.into());
    }
    Ok(Output {
        report,
        state: None,
        shot,
        missed: false,
    })
}

/// An MCP image as a picture the tool gives back: a JPEG, its size read from its frame.
fn picture(part: &Value) -> Result<Shot, String> {
    let mime = text(part, "mimeType").unwrap_or("no type");
    if mime != "image/jpeg" {
        return Err(format!(
            "Chrome sent a picture as {mime}, which is not passed on."
        ));
    }
    let data = text(part, "data").unwrap_or_default();
    let jpeg = (base64::engine::general_purpose::STANDARD.decode(data))
        .map_err(|why| format!("Chrome's picture could not be read: {why}."))?;
    let (width, height) = jpeg_size(&jpeg).unwrap_or((0, 0));
    Ok(Shot {
        jpeg,
        width,
        height,
    })
}

/// A JPEG's width and height, from its first frame's header.
fn jpeg_size(jpeg: &[u8]) -> Option<(u32, u32)> {
    let mut at = 2;
    while at + 9 <= jpeg.len() {
        if jpeg[at] != 0xFF {
            return None;
        }
        let marker = jpeg[at + 1];
        let length = usize::from(u16::from_be_bytes([jpeg[at + 2], jpeg[at + 3]]));
        // A frame's start (baseline, progressive or another coding), never a table's.
        if (0xC0..=0xCF).contains(&marker) && ![0xC4, 0xC8, 0xCC].contains(&marker) {
            let height = u16::from_be_bytes([jpeg[at + 5], jpeg[at + 6]]);
            let width = u16::from_be_bytes([jpeg[at + 7], jpeg[at + 8]]);
            return Some((u32::from(width), u32::from(height)));
        }
        at += 2 + length;
    }
    None
}

/// `url` as Chrome loads it: http or https only. Without a scheme, https, but http for this
/// machine: a dev server serves plain http.
pub(super) fn web_address(url: &str) -> Result<String, String> {
    let Some((scheme, _)) = url.split_once("://") else {
        let host = url.split(['/', '?', '#']).next().unwrap_or("");
        let name = host.rsplit_once(':').map_or(host, |(name, _)| name);
        let local = ["localhost", "0.0.0.0"].contains(&name)
            || name.starts_with("127.")
            || host.starts_with("[::1]");
        let url = format!("{}://{url}", if local { "http" } else { "https" });
        return web_address(&url);
    };
    if !scheme.eq_ignore_ascii_case("http") && !scheme.eq_ignore_ascii_case("https") {
        return Err(format!(
            "only http and https addresses open in the browser, not {scheme}:"
        ));
    }
    crate::browser::loadable(url)
        .ok_or_else(|| format!("`{url}` is not an address: give it whole, with no spaces"))
}

#[cfg(test)]
#[path = "chrome_tests.rs"]
mod tests;
