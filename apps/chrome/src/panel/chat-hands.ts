/**
 * The hands of the panel's chats. The tabs are the panel's, the same for every chat it serves; the
 * files are each chat's own: what an upload names is read from the folder of the chat whose agent
 * asks, so a page that steers one chat's agent is given nothing of another's. The folder is asked
 * at each call, since a chat may be served before the panel has its row. A chat whose own folder
 * could not be made runs in the folder that holds every chat's: it is given no file at all.
 */
import type { Request, Toolbox, WindowHost } from '@localix-code/runtime'
import { givenFiles, placeIn } from '@localix-code/runtime'

import type { FileReader } from '../hands/index.ts'
import { agentTools } from './agent-tools.ts'

export interface ChatHandsDeps {
  /** The panel's hands with the files one chat's agent may give a page. */
  readonly host: (files: FileReader) => WindowHost
  readonly request: Request
  /** The folder every chat's own is made in, as localixd named it. */
  readonly chats: string
  /** The folder of the chat `chat`; null while the panel does not know it. */
  readonly folderOf: (chat: string) => string | null
}

/** The tools of each chat by its id, made once and kept: they know what its agent has read. */
export function chatHands(deps: ChatHandsDeps): (chat: string) => Toolbox {
  const { host, request, chats, folderOf } = deps
  const kept = new Map<string, Toolbox>()
  return (chat) => {
    const known = kept.get(chat)
    if (known !== undefined) return known
    const tools = agentTools(
      host(async (paths) => {
        const folder = folderOf(chat)
        if (folder === null) throw new Error("this chat's folder is not known, so no file is read")
        if (folder === chats || placeIn([folder], chats) !== null)
          throw new Error(
            'this chat has no folder of its own, only the one that holds every chat, so no file is read: a new chat has one',
          )
        return givenFiles(request, paths, folder)
      }),
      'beside',
    )
    kept.set(chat, tools)
    return tools
  }
}
