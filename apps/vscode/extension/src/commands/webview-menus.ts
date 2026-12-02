/**
 * The commands of the chat page's native context menu (`webview/context`): on a file link open
 * it, open it to the side, reveal it, copy its path or relative path, add it to the chat; on a
 * message copy its text; on a code block copy it, insert it at the cursor, into a new file or
 * into the terminal. Each argument is parsed first (`webview-context.ts`); a wrong one is logged.
 */
import type { DraftPart } from '@localix-code/contracts'
import * as vscode from 'vscode'

import type { Log } from '../daemon/daemon-process.ts'
import { codeToFile, codeToTerminal, insertCode } from '../editor/code-block.ts'
import { openFile, revealInExplorer } from '../editor/open-file.ts'
import type { Chat } from '../chat.ts'
import { relativePath } from '../workspace-path.ts'
import type { FileTarget, TextTarget } from './webview-context.ts'
import { fileTarget, textTarget } from './webview-context.ts'

function linkRef(target: FileTarget): DraftPart {
  return target.folder
    ? { kind: 'ref', ref: { kind: 'folder', path: target.path } }
    : { kind: 'ref', ref: { kind: 'file', path: target.path, lines: target.lines } }
}

const copy = (text: string): Thenable<void> => vscode.env.clipboard.writeText(text)

export function webviewMenuCommands(chat: Chat, log: Log): vscode.Disposable[] {
  const onFile =
    (id: string, act: (target: FileTarget) => unknown) =>
    (arg: unknown): unknown => {
      const target = fileTarget(arg)
      if (target === null) log.warn(`${id}: the menu gave no file`)
      return target === null ? undefined : act(target)
    }
  const onText =
    (id: string, act: (target: TextTarget) => unknown) =>
    (arg: unknown): unknown => {
      const target = textTarget(arg)
      if (target === null) log.warn(`${id}: the menu gave no text`)
      return target === null ? undefined : act(target)
    }
  const file = (id: string, act: (target: FileTarget) => unknown): vscode.Disposable =>
    vscode.commands.registerCommand(id, onFile(id, act))
  const text = (id: string, act: (target: TextTarget) => unknown): vscode.Disposable =>
    vscode.commands.registerCommand(id, onText(id, act))
  return [
    file('localix.link.open', (target) => openFile(target.path, target.lines, false)),
    file('localix.link.openToSide', (target) => openFile(target.path, target.lines, true)),
    file('localix.link.reveal', (target) => revealInExplorer(target.path)),
    file('localix.link.copyPath', (target) => copy(target.path)),
    file('localix.link.copyRelativePath', (target) => copy(relativePath(target.path))),
    file('localix.link.addToChat', (target) => chat.insert([linkRef(target)])),
    text('localix.message.copy', (target) => copy(target.text)),
    text('localix.code.copy', (target) => copy(target.text)),
    text('localix.code.insert', (target) => insertCode(target.text)),
    text('localix.code.newFile', (target) => codeToFile(target.text, target.language)),
    text('localix.code.terminal', (target) => codeToTerminal(target.text)),
  ]
}
