//! Implements [`localixd_mcp::Resources`] for [`DaemonTools`]: serves the built-in
//! `ui://localix/terminal` MCP App view when `ToolSet::Full` is active and the
//! `localix://file/{path}` workspace file template.

use localixd_contracts::ext::files::FilesReadResult;
use localixd_mcp::{
    Reading, Resource, ResourceContent, ResourceError, ResourceTemplate, Resources,
    TERMINAL_APP_URI, ToolSet, terminal_app_content, terminal_app_resource,
};
use serde_json::json;

use crate::dispatch::DaemonTools;
use crate::files::resolve_entry;
use crate::pool::ComputerPool;

const FILE_URI_PREFIX: &str = "localix://file/";

impl<P: ComputerPool> Resources for DaemonTools<P> {
    fn list(&self) -> Vec<Resource> {
        match self.tool_set() {
            ToolSet::Core => Vec::new(),
            ToolSet::Full => vec![terminal_app_resource()],
        }
    }

    fn templates(&self) -> Vec<ResourceTemplate> {
        vec![ResourceTemplate {
            uri_template: "localix://file/{path}".to_owned(),
            name: "workspace_file".to_owned(),
            description: "Read a UTF-8 file from the active computer and working directory \
                (follows access.toml grants)."
                .to_owned(),
            mime_type: Some("text/plain".to_owned()),
        }]
    }

    fn read(&self, uri: String) -> Reading<'_> {
        Box::pin(self.read_resource(uri))
    }
}

impl<P: ComputerPool> DaemonTools<P> {
    async fn read_resource(&self, uri: String) -> Result<ResourceContent, ResourceError> {
        if uri == TERMINAL_APP_URI {
            return match self.tool_set() {
                ToolSet::Full => Ok(terminal_app_content()),
                ToolSet::Core => Err(ResourceError::NotFound(uri)),
            };
        }
        let Some(raw) = uri.strip_prefix(FILE_URI_PREFIX) else {
            return Err(ResourceError::NotFound(uri));
        };
        let path = decode_percent(raw);
        if path.is_empty() {
            return Err(ResourceError::NotFound(uri));
        }
        let target = self
            .pool()
            .resolve(None)
            .await
            .map_err(ResourceError::Failed)?;
        let (root, name, _abs) =
            resolve_entry(&target, &path).map_err(|_why| ResourceError::NotFound(uri.clone()))?;
        let answer: FilesReadResult = match target
            .client
            .call_typed(
                "_ai.localix/files/read",
                json!({ "root": root, "path": name }),
            )
            .await
        {
            Ok(answer) => answer,
            Err(error) => {
                if error.disconnected {
                    self.pool().evict(target.device_id);
                }
                let lower = error.message.to_ascii_lowercase();
                if lower.contains("not found")
                    || lower.contains("no such file")
                    || lower.contains("no such folder")
                {
                    return Err(ResourceError::NotFound(uri));
                }
                return Err(ResourceError::Failed(error.message));
            }
        };
        if answer.binary {
            return Err(ResourceError::Failed(format!(
                "`{path}` is a binary file ({} bytes)",
                u64::from(answer.size)
            )));
        }
        if answer.too_large {
            return Err(ResourceError::Failed(format!(
                "`{path}` is too large to read as a resource ({} bytes)",
                u64::from(answer.size)
            )));
        }
        let Some(text) = answer.text else {
            return Err(ResourceError::Failed(format!(
                "`{path}` returned no text content"
            )));
        };
        Ok(ResourceContent {
            uri,
            mime_type: "text/plain".to_owned(),
            text,
            meta: None,
        })
    }
}

fn decode_percent(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut idx = 0_usize;
    while idx < bytes.len() {
        if bytes.get(idx) == Some(&b'%')
            && let (Some(&hi_b), Some(&lo_b)) = (bytes.get(idx + 1), bytes.get(idx + 2))
            && let (Some(hi), Some(lo)) = (hex_val(hi_b), hex_val(lo_b))
        {
            out.push((hi << 4) | lo);
            idx += 3;
            continue;
        }
        if let Some(&b) = bytes.get(idx) {
            out.push(b);
        }
        idx += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| input.to_owned())
}

const fn hex_val(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}
