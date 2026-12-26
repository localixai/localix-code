//! How much of each agent's plan is used, as the agent last said it: the shares of its windows (five hours,
//! a week), which a person watches so as not to run out.

use tokio::io::{AsyncRead, AsyncWrite};

use crate::connection::Connection;
use crate::failed::Failed;
use crate::protocol::agent;
use crate::protocol::types::HarnessUsage;

/// A stretch of time an agent's plan has a limit for.
#[derive(Clone, Debug, PartialEq)]
pub struct Window {
    /// What a person knows it by: `5-hour`.
    pub name: String,
    /// How much of it is used, in percent.
    pub used: f64,
    /// When it begins anew, as RFC 3339 writes it.
    pub resets: Option<String>,
}

/// The windows of each agent that says them, by the agent's id: a model's is what stands before its `/`.
///
/// # Errors
///
/// When localixd does not say.
pub async fn plans<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
    on: &mut Connection<R, W>,
) -> Result<Vec<(String, Vec<Window>)>, Failed> {
    let all = on.request::<agent::AiLocalixUsageList>(&None).await?;
    let told = all.usage.into_iter().filter(|one| !one.windows.is_empty());
    Ok(told.map(windows).collect())
}

fn windows(of: HarnessUsage) -> (String, Vec<Window>) {
    let all = of.windows.into_iter().map(|one| Window {
        name: one.label,
        used: one.used_percent,
        resets: one.resets_at,
    });
    (of.harness, all.collect())
}
