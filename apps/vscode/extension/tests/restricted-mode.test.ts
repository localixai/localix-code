/**
 * The extension in a folder the person has not trusted (Restricted Mode), over a stand-in for the
 * `vscode` module and for the host: it activates, its chat view says why it is off with Trust This
 * Folder…, every command of its manifest says the same and nothing else, no setting is read and
 * the host (the engine, the agents) never starts; once trust is granted the host starts in the
 * same window, takes the view already drawn, and registers its commands where the stand-ins were.
 * The manifest's side (`capabilities.untrustedWorkspaces`) is `listing.test.ts`'s.
 */
import { readFileSync } from 'node:fs'

import { beforeEach, describe, expect, mock, test } from 'bun:test'

const MANIFEST = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as Record<string, unknown> & {
  readonly contributes: {
    readonly commands: readonly { readonly command: string }[]
    readonly menus: Readonly<Record<string, readonly { command?: string; when?: string }[]>>
  }
}
const COMMANDS = MANIFEST.contributes.commands.map((entry) => entry.command)
const LINE =
  'Localix Code works in a folder you trust: its agents read, edit and run commands here.'
const TRUST = 'Trust This Folder…'

type Listener = (value: unknown) => void
const disposable = (dispose: () => void) => ({ dispose })

const commands = new Map<string, (...args: unknown[]) => unknown>()
const providers = new Map<string, { resolveWebviewView: (view: unknown) => void }>()
const executed: unknown[][] = []
const shown: { readonly text: string; readonly labels: readonly string[] }[] = []
const settingsRead: string[] = []
const grants = new Set<() => void>()
const state = { trusted: false, pressed: undefined as string | undefined }

// The same names as every other test's stand-in for `vscode` (notify-center.test.ts): the files
// share one process, and a later mock of a module made already changes only the names it had.
void mock.module('vscode', () => ({
  ProgressLocation: undefined,
  ColorThemeKind: undefined,
  EventEmitter: undefined,
  Position: undefined,
  Range: undefined,
  authentication: undefined,
  extensions: undefined,
  Disposable: Object.assign(
    function Disposable(this: { dispose: () => void }, dispose: () => void) {
      this.dispose = dispose
    },
    {
      from: (...all: { dispose: () => void }[]) =>
        disposable(() => all.forEach((one) => one.dispose())),
    },
  ),
  Uri: {
    joinPath: (base: { path: string }, ...parts: string[]) => ({
      path: [base.path, ...parts].join('/'),
    }),
  },
  window: {
    createOutputChannel: () => ({
      debug: () => undefined,
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
      show: () => undefined,
      dispose: () => undefined,
    }),
    registerWebviewViewProvider: (
      id: string,
      provider: { resolveWebviewView: (view: unknown) => void },
    ) => {
      if (providers.has(id)) throw new Error(`a provider for ${id} is already registered`)
      providers.set(id, provider)
      return disposable(() => providers.delete(id))
    },
    showInformationMessage: (text: string, ...labels: string[]) => {
      shown.push({ text, labels })
      return Promise.resolve(state.pressed)
    },
  },
  commands: {
    registerCommand: (id: string, run: (...args: unknown[]) => unknown) => {
      if (commands.has(id)) throw new Error(`command '${id}' already exists`)
      commands.set(id, run)
      return disposable(() => commands.delete(id))
    },
    executeCommand: (...args: unknown[]) => {
      executed.push(args)
      return Promise.resolve()
    },
  },
  workspace: {
    get isTrusted() {
      return state.trusted
    },
    onDidGrantWorkspaceTrust: (listener: () => void) => {
      grants.add(listener)
      return disposable(() => grants.delete(listener))
    },
    getConfiguration: (section?: string) => {
      settingsRead.push(section ?? '')
      return { get: (_key: string, fallback: unknown) => fallback }
    },
  },
}))

/** The host as it starts in a trusted folder: it takes the chat view and its commands. */
const started: unknown[] = []
const handed: unknown[] = []
void mock.module('../src/host.ts', () => ({
  startHost: (
    context: unknown,
    _log: unknown,
    view: { serve: (resolve: (view: unknown) => void) => void },
  ) => {
    started.push(context)
    view.serve((resolved) => handed.push(resolved))
    return { chat: { dispose: () => Promise.resolve() } }
  },
}))
void mock.module('../src/commands/register.ts', () => ({
  registerCommands: () =>
    COMMANDS.map((id) => {
      if (commands.has(id)) throw new Error(`command '${id}' already exists`)
      commands.set(id, () => 'the real command')
      return disposable(() => commands.delete(id))
    }),
}))

const { activate } = await import('../src/extension.ts')

function contextOf() {
  return {
    subscriptions: [] as { dispose: () => void }[],
    extensionUri: { path: '/ext' },
    extension: { id: 'localix.localix-code', packageJSON: MANIFEST },
  }
}

/** A webview view as the editor resolves it: its page, its messages and its options. */
function viewOf() {
  const listeners = new Set<Listener>()
  const webview = {
    options: {} as { enableScripts?: boolean; localResourceRoots?: readonly { path: string }[] },
    html: '',
    cspSource: 'vscode-resource:',
    asWebviewUri: (uri: { path: string }) => ({ toString: () => `vscode-resource:${uri.path}` }),
    onDidReceiveMessage: (listener: Listener) => {
      listeners.add(listener)
      return disposable(() => listeners.delete(listener))
    },
  }
  const send = (message: unknown) => listeners.forEach((listener) => listener(message))
  return {
    view: { webview, visible: true, onDidDispose: () => disposable(() => undefined) },
    send,
    listeners,
  }
}

const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve))

beforeEach(() => {
  commands.clear()
  providers.clear()
  executed.length = 0
  shown.length = 0
  settingsRead.length = 0
  grants.clear()
  started.length = 0
  handed.length = 0
  state.trusted = false
  state.pressed = undefined
})

describe('in a folder not trusted', () => {
  test('it activates with its view and every command, and starts nothing', () => {
    activate(contextOf() as never)
    expect(started).toHaveLength(0)
    expect([...providers.keys()]).toEqual(['localix.chat'])
    expect([...commands.keys()].toSorted()).toEqual(COMMANDS.toSorted())
    expect(settingsRead).toEqual([])
  })

  test('its view holds the one line and Trust This Folder…, and nothing of the chat', () => {
    activate(contextOf() as never)
    const { view, send } = viewOf()
    providers.get('localix.chat')?.resolveWebviewView(view)
    const { html, options } = view.webview
    expect(html).toContain(`<p class="lx-wait-hint">${LINE}</p>`)
    expect(html).toContain(
      `<button type="button" class="lx-button lx-button-ink">${TRUST}</button>`,
    )
    expect(html).toContain('href="vscode-resource:/ext/dist/webview/index.css"')
    expect(html).not.toContain('index.js')
    expect(html).toContain('script-src &#39;nonce-')
    expect(html.match(/<button/g)).toHaveLength(1)
    expect(options.localResourceRoots?.map((root) => root.path)).toEqual(['/ext/dist/webview'])
    send({ anything: 'at all' })
    expect(executed).toEqual([['workbench.trust.manage']])
  })

  test('every command says the same line, and its button opens the trust editor', async () => {
    activate(contextOf() as never)
    state.pressed = TRUST
    for (const id of COMMANDS) await commands.get(id)?.()
    await settle()
    expect(shown).toHaveLength(COMMANDS.length)
    expect(new Set(shown.map((one) => `${one.text}|${one.labels.join(',')}`))).toEqual(
      new Set([`${LINE}|${TRUST}`]),
    )
    expect(executed).toHaveLength(COMMANDS.length)
    expect(new Set(executed.map((args) => args.join(' ')))).toEqual(
      new Set(['workbench.trust.manage']),
    )
  })

  test('a message put away runs nothing', async () => {
    activate(contextOf() as never)
    await commands.get('localix.newChat')?.()
    await settle()
    expect(executed).toEqual([])
  })
})

describe('when trust is granted', () => {
  test('the host starts in the same window, takes the view and the commands', () => {
    activate(contextOf() as never)
    const { view, listeners } = viewOf()
    providers.get('localix.chat')?.resolveWebviewView(view)
    for (const grant of grants) grant()
    expect(started).toHaveLength(1)
    expect(handed).toEqual([view])
    expect(listeners.size).toBe(0)
    expect(commands.get('localix.newChat')?.()).toBe('the real command')
    expect(grants.size).toBe(0)
  })

  test('a view first shown after trust goes to the host', () => {
    activate(contextOf() as never)
    for (const grant of grants) grant()
    const { view } = viewOf()
    providers.get('localix.chat')?.resolveWebviewView(view)
    expect(handed).toEqual([view])
    expect(view.webview.html).toBe('')
  })
})

describe('in a trusted folder', () => {
  test('the host starts at once, with no stand-in and no wait for trust', () => {
    state.trusted = true
    activate(contextOf() as never)
    expect(started).toHaveLength(1)
    expect(grants.size).toBe(0)
    expect(commands.get('localix.focus')?.()).toBe('the real command')
  })
})

describe("the chat view's title", () => {
  test('shows its actions only in a trusted folder', () => {
    const titles = (MANIFEST.contributes.menus['view/title'] ?? []).filter((entry) =>
      entry.when?.startsWith('view == localix.chat'),
    )
    expect(titles.length).toBeGreaterThan(0)
    for (const entry of titles) expect(entry.when).toContain('isWorkspaceTrusted')
  })
})
