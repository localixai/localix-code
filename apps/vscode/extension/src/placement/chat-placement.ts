/**
 * The chat view put where `localix.location` says (`placement-plan.ts` decides): moved with the
 * editor's `vscode.moveViews` on the first run and when the setting changes, the applied place
 * kept in the global state; "Move Chat…" sets the setting. With `localix.openInEditorOnStart` a
 * start opens the chat as an editor tab beside the current one instead.
 */
import * as vscode from 'vscode'

import type { Log } from '@localix-code/runtime'
import { describeError } from '@localix-code/runtime'
import type { Location } from './placement-plan.ts'
import { asLocation, CONTAINER_OF, placementPlan } from './placement-plan.ts'
import { CHAT_VIEW } from '../webview/chat-view.ts'

const PLACED_AT = 'localix.placedAt'

const config = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('localix')

const PICKS: readonly { readonly label: string; readonly location: Location }[] = [
  { label: '$(layout-sidebar-right) Right (Secondary Side Bar)', location: 'right' },
  { label: '$(layout-sidebar-left) Left (Primary Side Bar)', location: 'left' },
  { label: '$(layout-panel) Panel', location: 'panel' },
]

export interface PlacementDeps {
  readonly context: vscode.ExtensionContext
  readonly log: Log
  /** Opens the chat in an editor tab beside the current one. */
  readonly openBeside: () => void
}

async function apply(deps: PlacementDeps): Promise<void> {
  const setting = asLocation(config().get<unknown>('location', 'right'))
  const stored = deps.context.globalState.get<unknown>(PLACED_AT)
  const commands = await vscode.commands.getCommands(true)
  const plan = placementPlan({
    setting,
    placedAt: stored === undefined ? null : asLocation(stored),
    available: commands.includes(CONTAINER_OF[setting]),
  })
  if (plan.remember === null) return
  if (plan.moveTo === null) {
    deps.log.warn(`this editor has no place "${setting}" for the chat; it stays where it is`)
  } else {
    deps.log.info(`moving the chat to ${setting}`)
    await vscode.commands.executeCommand('vscode.moveViews', {
      viewIds: [CHAT_VIEW],
      destinationId: plan.moveTo,
    })
  }
  await deps.context.globalState.update(PLACED_AT, plan.remember)
  const beside = config().get('openInEditorOnStart', false)
  if (plan.reveal && !beside) await vscode.commands.executeCommand(`${CHAT_VIEW}.focus`)
}

/** Places the chat now and on each change of the setting; registers "Move Chat…". */
export function placeChat(deps: PlacementDeps): vscode.Disposable[] {
  const run = (): void =>
    void apply(deps).catch((error: unknown) =>
      deps.log.warn(`placing the chat: ${describeError(error)}`),
    )
  run()
  if (config().get('openInEditorOnStart', false)) deps.openBeside()
  return [
    vscode.workspace.onDidChangeConfiguration((change) => {
      if (change.affectsConfiguration('localix.location')) run()
    }),
    vscode.commands.registerCommand('localix.moveChat', async () => {
      const picked = await vscode.window.showQuickPick(PICKS, { title: 'Move Chat' })
      if (picked === undefined) return
      await config().update('location', picked.location, vscode.ConfigurationTarget.Global)
    }),
  ]
}
