/**
 * The Files tree as a place things are dropped (`drag/`): the project's own entries moved into a
 * folder (or copied with ⌥), and files from the computer written into it. A move asks once in
 * the ui's dialog, unless the person said not to ask again (remembered), and can be undone (the
 * line's Undo, or ⌘Z in the tree). A name the folder already holds, a folder into itself, and an
 * entry back into its own folder are not offered or are refused with a line. Files from the
 * computer above 25 MB are not written, and the line says so. Where the host knows the dropped
 * files' real places (a computer's app, `drag/computer.ts`), a dropped folder is made with what
 * it holds, and each file is read by the host.
 */
import type { ReactNode } from 'react'
import { useState } from 'react'

import { readBase64 } from '../composer/read-input.ts'
import { Dialog } from '../controls/dialog.tsx'
import type { Walked } from '../drag/computer.ts'
import { computerFiles, stepsInto } from '../drag/computer.ts'
import type { DragEntry } from '../drag/payload.ts'
import type { Move } from '../drag/rules.ts'
import { collision, goingInto, moveQuestion, movesInto, offered } from '../drag/rules.ts'
import type { DropEffect, DropRule } from '../drag/use-drag.ts'
import { usePageFlag } from '../flags.tsx'
import { joinPath, parentOf } from '../lib/paths.ts'
import type { TreeManage } from './tree-manage.tsx'

/** The largest file from the computer a drop writes into the project. */
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024

/** The page flag that remembers moves are not to be asked about. */
const MOVE_ASKED = 'drag.move-without-asking'

/** The line under the tree's tools: what a drop did (with Undo) or why it did not. */
interface DropLine {
  readonly text: string
  readonly undo?: () => void
}

interface Asking {
  readonly entries: readonly DragEntry[]
  readonly dir: string
}

/** What the tree gives its drops: the names a folder holds, and a folder read again. */
interface TreeSide {
  readonly names: (dir: string) => ReadonlySet<string>
  readonly reread: (dir: string) => void
}

export interface TreeDrop {
  /** The rule of the folder `dir` ('' for the project), which `open`s it when a drag lingers. */
  readonly rule: (dir: string, open: () => void) => DropRule
  readonly line: DropLine | null
  /** ⌘Z in the tree: the last move put back. */
  readonly undo: (() => void) | null
  readonly dialog: ReactNode
}

/** Each step of `moves` in turn: null when all went, else why the first that did not. */
async function each(moves: readonly Move[], step: (move: Move) => Promise<string | null>) {
  for (const move of moves) {
    const why = await step(move)
    if (why !== null) return why
  }
  return null
}

/** What writing dropped places needs of the tree: its files, its folders' names, a writer. */
interface Writing {
  readonly files: TreeManage['files']
  readonly tree: TreeSide
  readonly writer: (path: string, data: string) => Promise<string | null>
}

/**
 * Files dropped from the computer written by their real places, where the host knows them
 * (`drag/computer.ts`): a folder made and walked, each file read by the host. Answers the line the
 * drop leaves (none when all went), or `unplaced` where the host cannot tell the places: the
 * browser's files are written then.
 */
async function fromComputer(
  list: readonly File[],
  dir: string,
  on: Writing,
): Promise<DropLine | null | 'unplaced'> {
  const port = computerFiles()
  const places = port === null ? [] : await port.dropped(list.map((file) => file.name))
  if (port === null || places.length === 0) return 'unplaced'
  const named = places.map((p) => ({ from: p.name, to: joinPath(dir, p.name) }))
  const taken = collision(named, on.tree.names(dir), dir)
  if (taken !== null) return { text: taken }
  const walked = new Map<string, readonly Walked[]>()
  for (const place of places.filter((one) => one.folder))
    walked.set(place.path, await port.walk(place.path))
  const { steps, over } = stepsInto(dir, places, walked)
  let why: string | null = null
  for (const step of steps) {
    why =
      'mkdir' in step
        ? await on.files.create(step.mkdir, 'folder')
        : await on.writer(step.write, await port.read(step.from))
    if (why !== null) break
  }
  on.tree.reread(dir)
  if (why !== null) return { text: why }
  return over > 0 ? { text: 'Files over 25 MB are not added.' } : null
}

/** What a drop does to the files: move (with its Undo), copy, write files from the computer. */
function dropActs(manage: TreeManage, tree: TreeSide, say: (line: DropLine | null) => void) {
  const { files } = manage
  const reread = (moves: readonly Move[]) => {
    for (const dir of new Set(moves.flatMap((m) => [parentOf(m.from), parentOf(m.to)])))
      tree.reread(dir)
  }
  const renameAll = async (moves: readonly Move[]) => {
    const why = await each(moves, (m) => files.rename(m.from, m.to))
    reread(moves)
    if (why === null) for (const m of moves) manage.renamed(m.from, m.to)
    return why
  }
  return {
    move: async (entries: readonly DragEntry[], dir: string) => {
      const moves = movesInto(entries, dir)
      const why = await renameAll(moves)
      if (why !== null) return say({ text: why })
      const back = moves.map((m) => ({ from: m.to, to: m.from }))
      const undo = () => {
        say(null)
        void renameAll(back).then((failed) => failed !== null && say({ text: failed }))
      }
      say({ text: moveQuestion(entries, dir).replace(/^Move/, 'Moved').replace(/\?$/, '.'), undo })
    },
    copy: async (entries: readonly DragEntry[], dir: string) => {
      const copier = files.copy
      if (copier === undefined) return
      const why = await each(movesInto(entries, dir), (m) => copier(m.from, m.to))
      tree.reread(dir)
      say(why === null ? null : { text: why })
    },
    upload: async (list: readonly File[], dir: string) => {
      const writer = files.upload
      if (writer === undefined) return
      const placed = await fromComputer(list, dir, { files, tree, writer }).catch(
        (error: unknown) => ({ text: String(error) }),
      )
      if (placed !== 'unplaced') return say(placed)
      const fit = list.filter((file) => file.size <= MAX_UPLOAD_BYTES)
      const asMoves = fit.map((file) => ({ from: file.name, to: joinPath(dir, file.name) }))
      const taken = collision(asMoves, tree.names(dir), dir)
      if (taken !== null) return say({ text: taken })
      const why = await each(asMoves, async (m) => {
        const file = fit.find((one) => one.name === m.from)
        if (file === undefined) return null
        // A folder the browser hands over as a file of no bytes cannot be read: it says so.
        const data = await readBase64(file).catch(() => null)
        return data === null ? `'${file.name}' could not be read.` : writer(m.to, data)
      })
      tree.reread(dir)
      if (why !== null) return say({ text: why })
      say(fit.length < list.length ? { text: 'Files over 25 MB are not added.' } : null)
    },
  }
}

/** The question a move asks, with "Do Not Ask Again". */
function MoveAsk(props: {
  readonly asking: Asking
  readonly yes: (remember: boolean) => void
  readonly no: () => void
}) {
  const [remember, setRemember] = useState(false)
  return (
    <Dialog
      open
      tone="neutral"
      icon="folder"
      title={moveQuestion(props.asking.entries, props.asking.dir)}
      detail="It can be moved back with Undo."
      yes="Move"
      option={{ label: 'Do Not Ask Again', on: remember, set: setRemember }}
      onYes={() => props.yes(remember)}
      onClose={props.no}
    />
  )
}

const entriesOf = (payload: object | null): readonly DragEntry[] | null =>
  payload !== null && 'entries' in payload ? (payload.entries as readonly DragEntry[]) : null

export function useTreeDrop(manage: TreeManage | undefined, tree: TreeSide): TreeDrop | null {
  const [line, setLine] = useState<DropLine | null>(null)
  const [asking, setAsking] = useState<Asking | null>(null)
  const unasked = usePageFlag(MOVE_ASKED)
  if (manage === undefined) return null
  const { files } = manage
  const root = files.root.replace(/[\\/]+$/, '')
  const acts = dropActs(manage, tree, setLine)
  const take = (all: readonly DragEntry[], dir: string, effect: DropEffect) => {
    const entries = goingInto(all, dir)
    const taken = collision(movesInto(entries, dir), tree.names(dir), dir)
    if (taken !== null) return setLine({ text: taken })
    if (effect === 'copy') return void acts.copy(entries, dir)
    if (unasked.on) return void acts.move(entries, dir)
    setAsking({ entries, dir })
  }
  const rule = (dir: string, open: () => void): DropRule => ({
    takes: (coming) => {
      if (coming.files) return files.upload === undefined ? null : 'copy'
      const entries = entriesOf(coming.payload)
      if (entries === null || !offered(entries, root, dir)) return null
      return coming.copy && files.copy !== undefined ? 'copy' : 'move'
    },
    drop: ({ payload, files: dropped, computer, effect }) => {
      setLine(null)
      const entries = entriesOf(payload)
      if (entries !== null) return take(entries, dir, effect)
      if (dropped.length > 0 || computer) void acts.upload(dropped, dir)
    },
    linger: open,
  })
  const dialog = asking ? (
    <MoveAsk
      asking={asking}
      yes={(remember) => {
        if (remember) unasked.set(true)
        setAsking(null)
        void acts.move(asking.entries, asking.dir)
      }}
      no={() => setAsking(null)}
    />
  ) : null
  return { rule, line, undo: line?.undo ?? null, dialog }
}
