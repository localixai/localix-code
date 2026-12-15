/**
 * A task as the daemon wrote it (`WorkEntry`), read into the page's `TaskView`; one missing a
 * field the daemon always sends is skipped. Its board fields (column, place, note, worker, block,
 * result, steps) are read as they came: a column or an actor this client does not know is kept by
 * its name, never put in another, as the contract's open lists ask.
 */
import { isKnownWorkEntryActor } from '@localix-ai/localixd-sdk'
import type { TaskProject, TaskStep, TaskView } from '@localix-code/contracts'

import type { Obj } from '../wire.ts'
import { child, knownTag, list, num, sessionOf, str, time } from '../wire.ts'
import { linksOf } from './resources.ts'

/** Who made a step, as the page names them: `person`, `agent`, a worker's name, or a new kind. */
const WHO: {
  readonly [K in 'person' | 'agent' | 'worker']: (by: Obj) => string | null
} = {
  person: () => 'person',
  agent: () => 'agent',
  worker: (by) => str(by, 'name'),
}

function whoOf(by: Obj | null): string | null {
  const known = knownTag(by, isKnownWorkEntryActor, (actor) => actor.kind)
  return known === null ? str(by, 'kind') : WHO[known](by ?? {})
}

function stepOf(entry: Obj): TaskStep | null {
  const at = time(entry, 'at')
  const by = whoOf(child(entry, 'by'))
  if (at === null || by === null) return null
  const device = str(entry, 'device') ?? ''
  return { at, by, device, to: str(entry, 'to'), text: str(entry, 'text') }
}

/** Text the daemon leaves out when empty: null for absent and for empty alike. */
const said = (entry: Obj | null, key: string): string | null => {
  const text = str(entry, key)
  return text === null || text === '' ? null : text
}

export function taskOf(entry: Obj | null): TaskView | null {
  const id = str(entry, 'workId')
  const projectId = str(entry, 'projectId')
  const root = str(entry, 'root')
  const title = str(entry, 'title')
  const revision = num(entry, 'revision')
  const createdAt = time(entry, 'createdAt')
  const updatedAt = time(entry, 'updatedAt')
  if (id === null || projectId === null || root === null || title === null) return null
  if (revision === null || createdAt === null || updatedAt === null) return null
  return {
    id,
    projectId,
    root,
    title,
    revision,
    createdAt,
    updatedAt,
    archivedAt: time(entry, 'archivedAt'),
    chat: sessionOf(entry),
    links: linksOf(list(entry, 'resources')),
    column: str(entry, 'column') ?? 'backlog',
    order: num(entry, 'order') ?? createdAt,
    note: said(entry, 'note'),
    worker: said(entry, 'worker'),
    blocked: said(entry, 'blocked'),
    result: said(entry, 'result'),
    steps: list(entry, 'steps').flatMap((step) => stepOf(step) ?? []),
  }
}

/** A project as the board reads it (`WorkProject`); null when a field is missing. */
export function projectOf(entry: Obj | null): TaskProject | null {
  const projectId = str(entry, 'projectId')
  const root = str(entry, 'root')
  const doingLimit = num(entry, 'doingLimit')
  if (projectId === null || root === null || doingLimit === null) return null
  return { projectId, root, doingLimit }
}
