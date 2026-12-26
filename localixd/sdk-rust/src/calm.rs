//! The options of a session, and the calmest mode of those its agent has: the one it is asked in, as
//! what it is asked may carry text from anywhere.

use tokio::io::{AsyncRead, AsyncWrite};

use crate::ask::NoAnswer;
use crate::connection::Connection;
use crate::protocol::agent;
use crate::protocol::types::{
    SessionConfigOption, SessionConfigOptionSelect, SessionConfigSelectOption,
    SessionConfigSelectOptions, SetSessionConfigOptionRequest, SetSessionConfigOptionRequestId,
};

/// The modes that do nothing unasked, as agents name them, the one that does least first.
const CALM: [&str; 4] = ["read-only", "ask", "default", "plan"];

/// The mode a session is asked in, and the option it is set by.
#[derive(Clone, Debug)]
pub(crate) struct Calm {
    option: String,
    mode: String,
}

impl Calm {
    /// The calmest mode of those `options` have.
    pub(crate) fn of(options: &[SessionConfigOption]) -> Result<Self, NoAnswer> {
        let offered = select(options, "mode").ok_or(NoAnswer::NoCalmMode)?;
        let mode = calmest(&values(offered)).ok_or(NoAnswer::NoCalmMode)?;
        Ok(Self {
            option: offered.config_id.clone(),
            mode: mode.to_owned(),
        })
    }

    /// Puts the session in it. It is asked for whatever the session is thought to be in: an agent
    /// whose process was started again is in the mode it starts in.
    pub(crate) async fn put<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
        &self,
        on: &mut Connection<R, W>,
        session: &str,
    ) -> Result<(), NoAnswer> {
        set(on, session, &self.option, &self.mode).await?;
        Ok(())
    }

    /// Whether these options say that the session is in another.
    pub(crate) fn is_left(&self, options: &[SessionConfigOption]) -> bool {
        let now = select(options, "mode").filter(|mode| mode.config_id == self.option);
        now.is_some_and(|mode| mode.current_value != self.mode)
    }
}

/// Gives one of the session's options `value`: the options it has then.
pub(crate) async fn set<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
    on: &mut Connection<R, W>,
    session: &str,
    option: &str,
    value: &str,
) -> Result<Vec<SessionConfigOption>, NoAnswer> {
    let set = SetSessionConfigOptionRequest::Id(SetSessionConfigOptionRequestId::new(
        session.to_owned(),
        option.to_owned(),
        value.to_owned(),
    ));
    let set = on.request::<agent::SessionSetConfigOption>(&set).await?;
    Ok(set.config_options)
}

/// The select of this category, where the agent has one.
pub(crate) fn select<'a>(
    options: &'a [SessionConfigOption],
    category: &str,
) -> Option<&'a SessionConfigOptionSelect> {
    options.iter().find_map(|option| match option {
        SessionConfigOption::Select(one)
            if one.category.as_ref().and_then(Option::as_deref) == Some(category) =>
        {
            Some(one)
        }
        _ => None,
    })
}

/// What it offers, its groups one after another.
pub(crate) fn choices(option: &SessionConfigOptionSelect) -> Vec<&SessionConfigSelectOption> {
    match &option.options {
        SessionConfigSelectOptions::Array(all) => all.iter().collect(),
        SessionConfigSelectOptions::Array2(groups) => {
            groups.iter().flat_map(|group| &group.options).collect()
        }
    }
}

fn values(option: &SessionConfigOptionSelect) -> Vec<&str> {
    let all = choices(option).into_iter();
    all.map(|one| &*one.value).collect()
}

/// Some agents give a mode as an address that ends in its name.
fn calmest<'a>(values: &[&'a str]) -> Option<&'a str> {
    let named = |value: &str, name| value.rsplit('#').next() == Some(name);
    CALM.iter()
        .find_map(|calm| values.iter().find(|value| named(value, calm)))
        .copied()
}

#[cfg(test)]
mod tests {
    use super::calmest;

    #[test]
    fn of_the_modes_an_agent_has_the_calmest_is_taken() {
        assert_eq!(
            calmest(&["workspace-write", "read-only"]),
            Some("read-only")
        );
        assert_eq!(calmest(&["auto", "default", "plan"]), Some("default"));
        assert_eq!(
            calmest(&["https://a.example/m#agent", "https://a.example/m#plan"]),
            Some("https://a.example/m#plan")
        );
        assert_eq!(calmest(&["bypass"]), None);
    }
}
