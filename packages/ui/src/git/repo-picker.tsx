/** Which repository the view is of, where the project holds several: its name and a menu of the
 *  others. A project of one repository says nothing here, its name being the project's own. */
import { Glyph } from './git-glyphs.tsx'
import type { Repo } from '@localix-code/view/git'
import type { State } from '@localix-code/view/git'
import { Picker } from './picker.tsx'

const changes = (count: number) => `${count} ${count === 1 ? 'Change' : 'Changes'}`

// What a repository's menu row says under its name: its branch, and what changed in it.
const repoDetail = (repo: Repo) =>
  `${repo.branch ?? 'Detached'}${repo.changes ? ` · ${changes(repo.changes)}` : ''}`

export function RepoPicker(props: {
  readonly state: State
  readonly busy: string | null
  readonly pickRepo?: (folder: string) => void
}) {
  const { state, pickRepo, busy } = props
  const repos = state.repos ?? []
  const shown = repos.find((repo) => repo.folder === (state.at ?? '')) ?? repos[0]
  if (!shown || repos.length < 2) return null
  const others = repos.filter((repo) => repo !== shown && repo.changes).length
  const told = `Repository ${shown.name}${others ? `, ${others} other${others === 1 ? '' : 's'} with changes` : ''}`
  return (
    <Picker
      css="btn plain git-repo"
      label={told}
      off={!!busy || !pickRepo}
      entries={repos.map((repo) => ({
        label: repo.name,
        detail: repoDetail(repo),
        marked: repo === shown,
        run: () => {
          if (repo !== shown) pickRepo?.(repo.folder)
        },
      }))}
    >
      <Glyph name="folder" />
      <span className="git-repo-name">{shown.name}</span>
    </Picker>
  )
}
