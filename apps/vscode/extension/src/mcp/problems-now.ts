/**
 * The `problems` tool: what the editor finds wrong now, not what it found before the agent's last
 * edit. The file asked about and the files agents changed are brought up to date with the disk
 * first (`caught-up.ts`), and the files that use what those declare are looked at with them
 * (`used-by.ts`): a call an edit broke is in a file nobody opened. TypeScript's server is asked
 * outright (`typescript-problems.ts`), the others, linters among them, are waited for until they
 * have spoken of it (`problem-clock.ts`). The answer says which files were looked at now: of any
 * other the editor knows only what it last heard.
 */
import type { ToolOutput } from '@localix-code/runtime'
import type * as vscode from 'vscode'

import { caughtUp } from '../context/caught-up.ts'
import type { LanguageServers } from '../context/language-servers.ts'
import { isAt } from '../context/open-at.ts'
import type { Problem } from '../context/problems-text.ts'
import { problemsText } from '../context/problems-text.ts'
import { readProblems } from '../context/problems.ts'
import { TYPESCRIPT } from '../context/typescript-found.ts'
import { typescriptProblems } from '../context/typescript-problems.ts'
import type { UsedBy } from '../context/used-by.ts'
import { usedBy } from '../context/used-by.ts'
import { relativePath, workspaceUriOf } from '../workspace-path.ts'
import type { EditorParts } from './editor-parts.ts'
import { current, editedIn } from './editor-parts.ts'
import type { Looked } from './problem-parts.ts'
import { notes, problemOf, withAnswers } from './problem-parts.ts'

/** The most files that use what changed looked at, and how long they are looked for, then at. */
const MOST_USERS = 20
const FIND_MS = 3000
const LOOK_MS = 5000

type Docs = readonly vscode.TextDocument[]

const pathOf = (doc: vscode.TextDocument): string => relativePath(doc.uri.fsPath)

/** What TypeScript answered of the files it was asked for, by their paths. */
interface Answers {
  readonly found: ReadonlyMap<string, readonly Problem[]>
  /** Whether it answered for every file: the editor's own word is waited for longer if not. */
  readonly all: boolean
  /** Those there was no time left for. */
  readonly late: Docs
}

/** What TypeScript finds now in each of `docs` it answers for, one by one until `until`. */
async function askedNow(docs: Docs, until: number): Promise<Answers> {
  const found = new Map<string, readonly Problem[]>()
  const late: vscode.TextDocument[] = []
  let all = true
  for (const doc of docs) {
    if (Date.now() >= until) {
      late.push(doc)
      continue
    }
    const answer = TYPESCRIPT.has(doc.languageId) ? await typescriptProblems(doc) : null
    if (answer === null) all = false
    else {
      const path = pathOf(doc)
      found.set(
        path,
        answer.map((one) => problemOf(path, one)),
      )
    }
  }
  return { found, all, late }
}

const NO_USERS: UsedBy = { uris: [], whole: true }

/** The files that use what `docs` declare, once their servers can say. */
async function usersOf(docs: Docs, servers: LanguageServers): Promise<UsedBy> {
  if (docs.length === 0) return NO_USERS
  await Promise.all(docs.map((doc) => servers.ready(doc)))
  return usedBy(
    docs.map((doc) => doc.uri),
    { ms: FIND_MS, most: MOST_USERS },
  )
}

const errorsOf = (problems: readonly Problem[]): readonly Problem[] =>
  problems.filter(({ severity }) => severity === 'error')

/** What the editor has heard: of everything, or of `asked` and, of the files that use it, what is
 *  broken in them and not what they are only warned of. */
const heardOf = (asked: vscode.Uri | null, users: Docs): readonly Problem[] =>
  asked === null
    ? readProblems(null)
    : [
        ...readProblems(asked.fsPath),
        ...errorsOf(users.flatMap((doc) => readProblems(doc.uri.fsPath))),
      ]

/** The problems of the file at `path`, or of the workspace with none. */
export async function problemsNow(parts: EditorParts, path: string | null): Promise<ToolOutput> {
  const asked = path === null ? null : workspaceUriOf(path)
  const { docs, unsaved } = await current(parts, asked === null ? [] : [asked])
  const files = asked === null ? docs : docs.filter((doc) => isAt(doc, asked))
  if (asked !== null && files.length === 0)
    return { text: `${path} cannot be read as text: is it there?`, isError: true }
  const edited = editedIn(parts)
  const own = files.filter((doc) => edited.some((uri) => isAt(doc, uri)))
  const using = await usersOf(own, parts.servers)
  const users = (await caughtUp(using.uris)).docs
  const now = await askedNow(files, Infinity)
  const nowUsing = await askedNow(users, Date.now() + LOOK_MS)
  await parts.clock.current(now.all && nowUsing.all && files.length > 0)
  const said = [
    ...now.found,
    ...[...nowUsing.found].map(([of, all]) => [of, errorsOf(all)] as const),
  ]
  const { text } = problemsText(withAnswers(heardOf(asked, users), new Map(said)))
  const looked: Looked = {
    files: files.map(pathOf),
    users: users.filter((doc) => !nowUsing.late.includes(doc)).map(pathOf),
    more: !using.whole || nowUsing.late.length > 0,
    unsaved: unsaved.filter((doc) => files.includes(doc)).map(pathOf),
    whole: asked === null,
  }
  return { text: [text, ...notes(looked)].join('\n'), isError: false }
}
