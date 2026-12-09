//! A folder's Git as localixd keeps it (`_ai.localix/git/*`), the same calls every client
//! makes: the status, branches and commits read, a file's comparison, a change made (stage,
//! unstage, discard, commit, a branch, the remote's), one change block applied where it was
//! seen, what a chat attaches, the repositories under a folder. Git runs in the daemon; what it
//! refused comes back by kind, with the end of what git said when it ran.

use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

use super::Client;
use super::wire::Refused;
use super::wire::types::{
    GitBranchesResult, GitDiffResult, GitLogResult, GitPatchResult, GitRepositoriesResult,
    GitShowResult, GitStatusResult,
};

/// Why localixd did not do what was asked.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GitRefused {
    /// The refusal's kind as localixd names it (`not-a-repository`, `failed`), or `unreached`
    /// when the daemon did not answer.
    pub kind: String,
    pub message: String,
    /// The end of what git said, when it ran.
    pub output: Option<String>,
}

impl From<Refused> for GitRefused {
    fn from(refused: Refused) -> Self {
        // A refusal names its kind; any other error the daemon answered is a failure, and one
        // with no code is the connection's own.
        let kind = match (refused.code, refused.reason) {
            (_, Some(kind)) => kind,
            (Some(_), None) => "failed".to_owned(),
            (None, None) => "unreached".to_owned(),
        };
        Self {
            kind,
            message: refused.message,
            output: refused.output,
        }
    }
}

/// A change to a repository, by its method's last name and its params past the root.
pub struct GitChange {
    pub method: &'static str,
    pub params: Value,
}

impl Client {
    /// `root`'s status; with `full`, each file's lines and what git ignores too.
    ///
    /// # Errors
    /// Why localixd did not read it.
    pub fn git_status(&self, root: &str, full: bool) -> Result<GitStatusResult, GitRefused> {
        let params = json!({ "root": root, "counts": full, "ignored": full });
        self.git_answer("status", &params)
    }

    /// `root`'s local branches, newest first.
    ///
    /// # Errors
    /// Why localixd did not read them.
    pub fn git_branches(&self, root: &str) -> Result<GitBranchesResult, GitRefused> {
        self.git_answer("branches", &json!({ "root": root }))
    }

    /// The newest `limit` commits of `root`'s head.
    ///
    /// # Errors
    /// Why localixd did not read them.
    pub fn git_log(&self, root: &str, limit: u64) -> Result<GitLogResult, GitRefused> {
        self.git_answer("log", &json!({ "root": root, "limit": limit }))
    }

    /// `path`'s comparison under `root`, the whole file as context.
    ///
    /// # Errors
    /// Why localixd did not read it.
    pub fn git_diff(
        &self,
        root: &str,
        path: &str,
        staged: bool,
        from: Option<&str>,
    ) -> Result<GitDiffResult, GitRefused> {
        let mut params = json!({ "root": root, "path": path, "staged": staged, "whole": true });
        if let Some(from) = from {
            params["from"] = json!(from);
        }
        self.git_answer("diff", &params)
    }

    /// The uncommitted changes of `root` against its head (`staged`: only what is staged).
    ///
    /// # Errors
    /// Why localixd did not read them.
    pub fn git_patch(&self, root: &str, staged: bool) -> Result<GitPatchResult, GitRefused> {
        self.git_answer("patch", &json!({ "root": root, "staged": staged }))
    }

    /// Commit `commit` of `root`, as git shows it.
    ///
    /// # Errors
    /// Why localixd did not read it.
    pub fn git_show(&self, root: &str, commit: &str) -> Result<GitShowResult, GitRefused> {
        self.git_answer("show", &json!({ "root": root, "commit": commit }))
    }

    /// The repositories at and under `root`.
    ///
    /// # Errors
    /// Why localixd did not list them.
    pub fn git_repositories(&self, root: &str) -> Result<GitRepositoriesResult, GitRefused> {
        self.git_answer("repositories", &json!({ "root": root }))
    }

    /// `change` made to the repository of `root`, waited for as long as localixd lets git run.
    ///
    /// # Errors
    /// Why localixd did not make it.
    pub fn git_change(&self, root: &str, change: GitChange) -> Result<(), GitRefused> {
        let mut params = change.params;
        params["root"] = json!(root);
        let method = format!("_ai.localix/git/{}", change.method);
        (self.refusable(&method, &params, super::client::GIT_CHANGE_MOST))
            .map(drop)
            .map_err(GitRefused::from)
    }

    fn git_answer<T: DeserializeOwned>(
        &self,
        method: &str,
        params: &impl Serialize,
    ) -> Result<T, GitRefused> {
        let method = format!("_ai.localix/git/{method}");
        let said = self.refusable(&method, params, super::client::GIT_READ_MOST)?;
        serde_json::from_value(said).map_err(|why| GitRefused {
            kind: "failed".to_owned(),
            message: format!("localixd's answer does not read: {why}"),
            output: None,
        })
    }
}

#[cfg(test)]
#[path = "git_tests.rs"]
mod tests;
