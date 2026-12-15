/**
 * The `@` list's rows at a level (`scope.ts`): the top (`top-level.ts`), a folder, symbols,
 * terminals, problems, chats (`levels.ts`), Git (`git-level.ts`) and GitHub (`github-level.ts`),
 * each with the crumbs that lead to it. One table typed over the levels says who answers which.
 */
import type * as vscode from 'vscode'

import { githubLevels } from './github-level.ts'
import { gitLevels } from './git-level.ts'
import { simpleLevels } from './levels.ts'
import type { Found, LevelQuery, Levels, MentionSources } from './level-types.ts'
import { topLevel } from './top-level.ts'
import { parseScope } from '@localix-code/runtime'

const LEVELS: Levels = {
  top: (query) => topLevel(query.text, query.sources, query.token),
  ...simpleLevels,
  ...gitLevels,
  ...githubLevels,
  // The board and the web pages are the app's: the editor lists no cards and has no pages of its
  // own, so it never leads there.
  board: () => Promise.resolve({ results: [], crumbs: [], partial: false }),
  pages: () => Promise.resolve({ results: [], crumbs: [], partial: false }),
}

/** The rows for `text` at the level `scope` names; `token` is cancelled by a newer query. */
export function findMentions(
  text: string,
  scope: string | null,
  sources: MentionSources,
  token: vscode.CancellationToken,
): Promise<Found> {
  const parsed = parseScope(scope)
  const answer = LEVELS[parsed.level] as (query: LevelQuery) => Promise<Found>
  return answer({ scope: parsed, text, sources, token })
}
