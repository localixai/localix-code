/**
 * The one toast (`?toast=<state>`, `toast/toaster.tsx`) over a chat, as every product shows it: something done, a calm failure,
 * a serious one, and another chat that asks; each in few words, and in as many as a file's name, a program or a chat's title may
 * bring. It comes again as it leaves, so the frame always has it.
 */
import { onToast, showToast, toastNow } from '@localix-code/ui/catalog'
import type { ToastLook, ToastOptions } from '@localix-code/ui/catalog'

import { drawStory } from './frame.tsx'

const run = () => undefined

/** A chat's title is its first message until its agent gives it another: up to 200 characters. */
const LONG_NAME =
  'Look at the logs of the last build and mend everything that fell, then run the tests again and send me a short report of what has changed in every package and whether the phone still draws'
/** What cannot be broken at a space: an address, a path, a tool's own name. */
const UNBROKEN =
  'https://build.example.com/atlas/atlas-web/actions/runs/20593847561/job/59143847561#step:14:1892/packages/ui/src/follow-events.ts'
const COMMAND =
  'cd ~/code/atlas && bun install --frozen-lockfile && bun run check && bun run test:layout --project=chromium'
const GIT_SAYS = [
  'Push failed: To https://git.example.com/atlas/atlas-web.git',
  ' ! [rejected]  fix-cart -> fix-cart (non-fast-forward)',
  'error: failed to push some refs to the remote.',
  'hint: Updates were rejected because the tip of your current branch is behind its remote counterpart.',
  'hint: If you want to integrate the remote changes, use git pull before pushing again.',
  'hint: See the note about fast-forwards in git push --help for details, and ask whoever keeps the branch if it was written anew.',
].join('\n')

type Said = readonly [text: string, look: ToastLook, options?: ToastOptions]

const TOASTS = {
  done: [
    'Saved app-release.apk',
    'done',
    { detail: 'Downloads/Localix Code · 13 KB', action: { label: 'Open', run } },
  ],
  'done-long': [
    `Saved ${'quarterly-report-with-every-appendix-'.repeat(4)}final.pdf`,
    'done',
    { detail: 'Downloads/Localix Code · 13 MB', action: { label: 'Open', run } },
  ],
  calm: ['iPhone 17 Pro did not stop', 'calm', { detail: 'It is busy with an update.' }],
  failed: ['The computer is not connected yet', 'error'],
  'failed-long': [GIT_SAYS, 'error'],
  asks: [
    'Fix the build',
    'waits',
    { detail: 'Run this command?', glance: 'bun test', action: { label: 'View', run } },
  ],
  'asks-long': [
    LONG_NAME,
    'waits',
    { detail: `${LONG_NAME}?`, glance: COMMAND, action: { label: 'View', run } },
  ],
  'asks-unbroken': [
    UNBROKEN,
    'waits',
    { detail: `Allow ${UNBROKEN}?`, glance: UNBROKEN, action: { label: 'View', run } },
  ],
} satisfies Readonly<Record<string, Said>>

/** Each state in words, in the order the catalogue lists them. */
export const TOAST_FRAMES: readonly (readonly [keyof typeof TOASTS, string])[] = [
  ['done', 'Something done'],
  ['done-long', 'Something done, a long name'],
  ['calm', 'It did not happen'],
  ['failed', 'A serious failure'],
  ['failed-long', 'A serious failure in many lines'],
  ['asks', 'Another chat asks'],
  ['asks-long', 'Another chat asks, everything long'],
  ['asks-unbroken', 'Another chat asks, nothing to break at'],
]

const isToast = (name: string): name is keyof typeof TOASTS => name in TOASTS

export function drawToast(root: HTMLElement, name: string, query: URLSearchParams): void {
  drawStory(root, 'long', query)
  if (!isToast(name)) return
  const said: Said = TOASTS[name]
  const show = () => showToast(...said)
  onToast(() => {
    if (toastNow() === null) show()
  })
  show()
}
