//! An entry brought out in its project's tree: every folder down to it is opened and kept open,
//! as the person's own hand would leave them, and it is picked as the tree is next told. A file a
//! window's tab shows is brought out so, and a folder a chat names. A folder the person shuts
//! stays shut until the entry is brought out again.

use super::Desk;
use crate::feed::{Entity, Op};
use crate::files;
use crate::projects::ProjectId;

impl Desk {
    /// Entry `rel` of `project`'s tree (its names under the project's folder joined by `/`)
    /// brought out: the folders above it opened, and it too when it is a folder. A path that
    /// leads out of the project's folder, or through anything there that is not a folder,
    /// opens and picks nothing.
    pub(super) fn tree_reveal(&self, project: ProjectId, rel: &str) {
        let Some(known) = self.project_by_id(project) else {
            return;
        };
        let root = known.path.canonicalize().unwrap_or(known.path);
        let Some(entry) = files::within(&root, rel).filter(|_| !rel.is_empty()) else {
            return;
        };
        // Each folder down to it by its path, the entry's own last when it is a folder.
        let mut folders: Vec<String> = vec![];
        let names: Vec<&str> = rel.split('/').collect();
        let down = if entry.is_dir() {
            names.len()
        } else {
            names.len() - 1
        };
        for name in names.into_iter().take(down) {
            let above = folders.last().map(|above| format!("{above}/"));
            folders.push(above.unwrap_or_default() + name);
        }
        let folder = |dir: &String| files::within(&root, dir).is_some_and(|dir| dir.is_dir());
        if !folders.iter().all(folder) {
            return;
        }
        let opened = self.feed.write(|write| {
            let mut changed = false;
            for dir in &folders {
                changed |= files::open(write.tx(), project, dir)?;
            }
            if changed {
                write.record(&Entity::Files { project }, Op::Upserted)?;
            }
            Ok(())
        });
        match opened {
            Ok(()) => self.tree_touched(project, &[], Some(rel.to_string())),
            Err(why) => log::warn!("files: the folders down to an entry were not opened: {why}"),
        }
    }
}
