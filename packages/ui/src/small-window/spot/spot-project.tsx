/**
 * The project a session of the window is of, at the end of its line: the agent has its files and its
 * rules at hand. A press chooses another one, of those the person has sessions in; the next question
 * is then asked there.
 */
import type { SessionRow } from '@localix-code/contracts'
import { useMemo } from 'react'

import { Button } from '../../controls/button.tsx'
import { Menu } from '../../controls/menu.tsx'
import { projectsOf } from './spot-face.ts'
import type { SpotNow } from './spot-port.ts'

export function SpotProject(props: {
  readonly now: SpotNow | null
  readonly sessions: readonly SessionRow[]
  readonly work: (folder: string) => void
  /** The keys go back to the field. */
  readonly restore: () => void
}) {
  const { now, sessions, work, restore } = props
  const project = now?.project ?? null
  const all = useMemo(() => projectsOf(project, sessions), [project, sessions])
  if (all.length === 0) return null
  const name = all.find(({ path }) => path === project)?.name ?? 'No Project'
  return (
    <Menu
      label="Projects"
      filter="Find a project"
      align="end"
      restore={restore}
      entries={all.map(({ path, name: label, near }) => ({
        id: path,
        label,
        checked: path === project,
        ...(near === null ? {} : { detail: near }),
      }))}
      pick={({ id }) => {
        if (id !== project) work(id)
      }}
      trigger={(trigger) => (
        <Button
          {...trigger}
          small
          className="lx-spot-project"
          title={`Project: ${project ?? name}`}
        >
          {name}
        </Button>
      )}
    />
  )
}
