/**
 * The language servers of this window, ready to be asked. The first question about a language is
 * what has the editor start its server, and one asked while it starts or reads the project is
 * answered with nothing, or of the open files alone, which an agent reads as the whole truth. So a
 * question waits until the extensions that serve the language run, and TypeScript's has the
 * project read. No event says that any other server has: an empty answer of one that has never
 * answered is asked again, four times at most.
 */
import { extname } from 'node:path'

import * as vscode from 'vscode'

import { relativePath } from '../workspace-path.ts'
import { caughtUp } from './caught-up.ts'
import type { Served } from './server-start.ts'
import {
  emptyNote,
  languagesByEnding,
  mainFiles,
  pauseBefore,
  servesLanguage,
} from './server-start.ts'
import { TYPESCRIPT } from './typescript-found.ts'
import { typescriptRead } from './typescript-problems.ts'
import { within } from './within.ts'

/** The longest one question waits for a server to start and read the project. */
const READY_MS = 30_000

/** Said when it may have read a part of it alone. */
export const READING =
  '(the language server is still reading the project: there may be more, ask again in a while)'

/** What a server found, and what the answer adds when there may be more. */
export interface Asked<T> {
  readonly found: readonly T[]
  readonly note: string | null
}

/** How many files of a project tell what it is written in, and those that never do. */
const SAMPLE = 2000
const NOT_ITS_OWN = '**/{node_modules,.git,dist,build,out,target,vendor,.venv,venv}/**'

/** The most languages whose servers are started for a question about the whole project. */
const MOST_LANGUAGES = 3

const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

/** The extensions that run code for `language`. */
const serving = (language: string): readonly vscode.Extension<unknown>[] =>
  vscode.extensions.all.filter((one) => servesLanguage(one.packageJSON, language))

export class LanguageServers {
  private readonly known = new Map<string, Served>()
  private started: Promise<readonly vscode.TextDocument[]> | null = null

  /** What `ask` finds for `doc`, asked once its server can answer. */
  async asked<T>(
    doc: vscode.TextDocument,
    ask: () => Thenable<readonly T[] | undefined>,
  ): Promise<Asked<T>> {
    const language = doc.languageId
    const read = await this.ready(doc)
    let found = (await ask()) ?? []
    for (let asked = 1; found.length === 0; asked += 1) {
      const wait = TYPESCRIPT.has(language)
        ? null
        : pauseBefore(asked, this.of(language), Date.now())
      if (wait === null) break
      await pause(wait)
      found = (await ask()) ?? []
    }
    if (found.length > 0) this.known.set(language, { ...this.of(language), answered: true })
    if (!read) return { found, note: READING }
    return { found, note: found.length > 0 ? null : emptyNote(this.of(language), language) }
  }

  /**
   * Until the servers of the languages the project is mostly written in run: a question about the
   * whole project, asked with no file open, has none to answer it. False when they do not yet.
   */
  async readyForAll(): Promise<boolean> {
    this.started ??= this.start()
    const docs = await this.started
    return (await Promise.all(docs.map((doc) => this.ready(doc)))).every(Boolean)
  }

  /** A file opened of each main language. */
  private async start(): Promise<readonly vscode.TextDocument[]> {
    const languages = languagesByEnding(vscode.extensions.all.map((one) => one.packageJSON))
    const languageOf = (file: string): string | null => {
      const language = languages.get(extname(file)) ?? null
      return language !== null && serving(language).length > 0 ? language : null
    }
    const files = await vscode.workspace.findFiles('**/*', NOT_ITS_OWN, SAMPLE)
    const byPath = new Map(files.map((uri) => [relativePath(uri.fsPath), uri]))
    const main = mainFiles([...byPath.keys()], languageOf, MOST_LANGUAGES)
    const { docs } = await caughtUp(main.flatMap((path) => byPath.get(path) ?? []))
    return docs
  }

  /** Until the servers of `doc`'s language run and know its project; false when they do not yet. */
  async ready(doc: vscode.TextDocument): Promise<boolean> {
    const until = Date.now() + READY_MS
    const starting = serving(doc.languageId).filter((one) => !one.isActive)
    const started = Promise.allSettled(starting.map((one) => one.activate()))
    if ((await within(started, READY_MS)) === null) return false
    if (!TYPESCRIPT.has(doc.languageId)) return true
    return (await within(typescriptRead(doc), until - Date.now())) !== null
  }

  private of(language: string): Served {
    const known = this.known.get(language) ?? {
      served: serving(language).length > 0,
      answered: TYPESCRIPT.has(language),
      since: Date.now(),
    }
    this.known.set(language, known)
    return known
  }
}
