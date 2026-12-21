//! The port as `contracts` defines it (`localixd_contracts::store::Store`), over the store's own
//! calls: each call is the inherent one, its error put in the port's terms by the `From` below.

use localixd_contracts::ext::models::ModelValue;
use localixd_contracts::ext::prefs::{PrefKey, Prefs};
use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::store::{
    HarnessFacts, Mark, ProjectRecord, SessionKey, SessionRecord, Store, StoreError, WorkKept,
    WorkWrite,
};

use crate::{Error, SqliteStore};

/// The store's error in the port's terms: `Taken` and a file written by a newer localixd stay
/// typed, everything else is the backend's failure with its whole cause as the source.
impl From<Error> for StoreError {
    fn from(error: Error) -> Self {
        match error {
            Error::Taken => Self::Taken,
            Error::Newer { found, latest, .. } => Self::Newer { found, latest },
            other @ (Error::Unknown { .. }
            | Error::Backup { .. }
            | Error::Step { .. }
            | Error::Check { .. }
            | Error::Private { .. }
            | Error::Facts(_)
            | Error::FactsShape
            | Error::Sqlite { .. }) => Self::Backend(Box::new(other)),
        }
    }
}

impl Store for SqliteStore {
    fn id_for(
        &mut self,
        harness: &HarnessId,
        harness_session: &str,
        cwd: &str,
    ) -> Result<SessionId, StoreError> {
        Self::id_for(self, harness, harness_session, cwd).map_err(StoreError::from)
    }

    fn records(&mut self, keys: &[SessionKey]) -> Result<Vec<SessionRecord>, StoreError> {
        Self::records(self, keys).map_err(StoreError::from)
    }

    fn get(&self, id: &SessionId) -> Result<Option<SessionRecord>, StoreError> {
        Self::get(self, id).map_err(StoreError::from)
    }

    fn find(
        &self,
        harness: &HarnessId,
        harness_session: &str,
    ) -> Result<Option<SessionId>, StoreError> {
        Self::find(self, harness, harness_session).map_err(StoreError::from)
    }

    fn rebind(
        &mut self,
        id: &SessionId,
        harness: &HarnessId,
        harness_session: &str,
    ) -> Result<(), StoreError> {
        Self::rebind(self, id, harness, harness_session).map_err(StoreError::from)
    }

    fn keep(&mut self, id: &SessionId) -> Result<(), StoreError> {
        Self::keep(self, id).map_err(StoreError::from)
    }

    fn remove(&mut self, id: &SessionId) -> Result<(), StoreError> {
        Self::remove(self, id).map_err(StoreError::from)
    }

    fn listed(&self) -> Result<Vec<SessionRecord>, StoreError> {
        Self::listed(self).map_err(StoreError::from)
    }

    fn mark(&mut self, id: &SessionId, mark: &Mark) -> Result<(), StoreError> {
        Self::mark(self, id, mark).map_err(StoreError::from)
    }

    fn rename(&mut self, id: &SessionId, title: &str) -> Result<(), StoreError> {
        Self::rename(self, id, title).map_err(StoreError::from)
    }

    fn facts(&self, harness: &HarnessId) -> Result<HarnessFacts, StoreError> {
        Self::facts(self, harness).map_err(StoreError::from)
    }

    fn save_facts(&mut self, harness: &HarnessId, change: &HarnessFacts) -> Result<(), StoreError> {
        Self::save_facts(self, harness, change).map_err(StoreError::from)
    }

    fn favorites(&self) -> Result<Vec<ModelValue>, StoreError> {
        let kept = Self::favorites(self).map_err(StoreError::from)?;
        // A row that is no model value (damaged by hand) reads as nothing (S4).
        Ok(kept
            .into_iter()
            .filter_map(|value| ModelValue::try_from(value).ok())
            .collect())
    }

    fn set_favorites(&mut self, favorites: &[ModelValue]) -> Result<(), StoreError> {
        let values: Vec<String> = favorites
            .iter()
            .map(|value| value.as_str().to_owned())
            .collect();
        Self::set_favorites(self, &values).map_err(StoreError::from)
    }

    fn prefs(&self) -> Result<Prefs, StoreError> {
        let kept = Self::prefs(self).map_err(StoreError::from)?;
        // A row whose key is no key or whose value is no JSON (damaged by hand) reads as
        // nothing (S4).
        Ok(kept
            .into_iter()
            .filter_map(|(key, value)| {
                let key = PrefKey::try_from(key).ok()?;
                Some((key, serde_json::from_str(&value).ok()?))
            })
            .collect())
    }

    fn set_pref(
        &mut self,
        key: &PrefKey,
        value: Option<&serde_json::Value>,
    ) -> Result<(), StoreError> {
        let text = value.map(serde_json::Value::to_string);
        Self::set_pref(self, key.as_str(), text.as_deref()).map_err(StoreError::from)
    }

    fn projects(&self) -> Result<Vec<ProjectRecord>, StoreError> {
        let kept = Self::projects(self).map_err(StoreError::from)?;
        // A row with an empty path, a negative number or a `repo` other than 0 and 1 (damaged
        // by hand) reads as nothing (S4).
        Ok(kept
            .into_iter()
            .filter_map(|(path, pinned, opened, repo)| {
                let pinned = match pinned {
                    Some(place) => Some(u32::try_from(place).ok()?),
                    None => None,
                };
                let repo = match repo {
                    0 => false,
                    1 => true,
                    _ => return None,
                };
                (!path.is_empty()).then_some(())?;
                Some(ProjectRecord {
                    path,
                    pinned,
                    opened: u64::try_from(opened).ok()?,
                    repo,
                })
            })
            .collect())
    }

    fn set_projects(&mut self, projects: &[ProjectRecord]) -> Result<(), StoreError> {
        let rows: Vec<crate::projects::ProjectRow> = projects
            .iter()
            .map(|project| {
                (
                    project.path.clone(),
                    project.pinned.map(i64::from),
                    i64::try_from(project.opened).unwrap_or(i64::MAX),
                    i64::from(project.repo),
                )
            })
            .collect();
        Self::set_projects(self, &rows).map_err(StoreError::from)
    }

    fn work(&self) -> Result<WorkKept, StoreError> {
        Self::work(self).map_err(StoreError::from)
    }

    fn save_work(&mut self, write: &WorkWrite) -> Result<(), StoreError> {
        Self::save_work(self, write).map_err(StoreError::from)
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;

    #[test]
    fn the_port_keeps_taken_and_a_newer_file_typed_and_the_cause_as_the_source() {
        let newer = Error::Newer {
            path: PathBuf::from("/h/daemon.db"),
            found: 7,
            latest: 6,
        };
        assert!(matches!(
            StoreError::from(newer),
            StoreError::Newer {
                found: 7,
                latest: 6
            }
        ));
        assert!(matches!(StoreError::from(Error::Taken), StoreError::Taken));
        let private = Error::Private {
            path: PathBuf::from("/h/daemon.db"),
            source: std::io::Error::other("denied"),
        };
        let StoreError::Backend(source) = StoreError::from(private) else {
            panic!("not a backend error");
        };
        assert_eq!(
            source.to_string(),
            "cannot make /h/daemon.db readable by its owner alone"
        );
        assert_eq!(
            source.source().map(ToString::to_string).as_deref(),
            Some("denied")
        );
    }

    #[test]
    fn a_version_no_release_wrote_is_the_backends_with_its_number() {
        let error = Error::Unknown {
            path: PathBuf::from("/h/daemon.db"),
            found: -1,
            oldest: 5,
        };
        let StoreError::Backend(source) = StoreError::from(error) else {
            panic!("not a backend error");
        };
        assert!(
            source.to_string().contains("has store version -1"),
            "{source}"
        );
    }
}
