/**
 * What an agent does with what is around a page or inside it (`hard-cases.ts` has the rest): the
 * frames and components it is made of, the dialogs it opens, the tabs and files it sends out.
 */
import type { HardCase } from './hard-cases.ts'

const act = (input: Readonly<Record<string, unknown>>) => ({ action: 'interact', ...input })

/** Pages made of other pages, and of components. */
export const INSIDE: readonly HardCase[] = [
  {
    what: 'a field in a frame of the same site',
    page: 'frames.html',
    steps: [act({ fill: { Street: 'Main 1' }, click: 'Save street' })],
    saw: { frames: { Street: { value: 'Main 1' } } },
  },
  {
    what: 'a field in a frame of another site',
    page: 'frames.html',
    steps: [act({ fill: { 'Card number': '4242' }, click: 'Save card number' })],
    saw: { frames: { 'Card number': { value: '4242' } } },
    says: [/iframe "Card details"\n\s+- main/, /\[f\d+e\d+\]/],
  },
  {
    what: "a component's own words, and those given to it",
    page: 'shadow.html',
    steps: [act({}), act({ click: 'Start plan' })],
    saw: { started: 1 },
    first: ['Three runs and a long ride.', 'button "Start plan"', 'Card footer'],
  },
  {
    what: 'a button in a closed component, and one two components deep',
    page: 'shadow.html',
    steps: [act({ click: ['Accept cookies', 'Inner action'] })],
    saw: { closed: 1, inner: 1 },
  },
]

/** Files given to a page. */
export const FILES: readonly HardCase[] = [
  {
    what: 'a file for its field',
    page: 'files.html',
    steps: [act({ upload: { Photo: '/tmp/ada.png' } })],
    saw: { photo: 'ada.png:11' },
    says: ['Gave "Photo"'],
  },
  {
    what: 'a file for the button that opens a chooser, its field hidden or made as it is pressed',
    page: 'files.html',
    steps: [act({ upload: { 'Attach a file': '/tmp/a.csv', 'Upload receipt': '/tmp/r.pdf' } })],
    saw: { attached: 'a.csv:11', made: 'r.pdf:11' },
  },
  {
    what: 'a file dropped where the page takes them',
    page: 'files.html',
    steps: [act({ upload: { 'Drop a file here': '/tmp/b.txt' } })],
    saw: { dropped: 'b.txt:11' },
  },
]

/** The page's own dialogs, and the tabs and files it sends out. */
export const OUTSIDE: readonly HardCase[] = [
  {
    what: 'an alert, read and closed',
    page: 'dialogs.html',
    steps: [act({ click: 'Say hello' })],
    saw: { hello: 1 },
    says: ['an alert: "Hello from the page"'],
  },
  {
    what: 'a confirm refused and told, then agreed to: the row it was for and no other',
    page: 'dialogs.html',
    steps: [act({}), act({ click: 'e3' }), act({ click: 'e3', dialog: 'accept' })],
    saw: { removed: ['Dana Whitford'] },
    first: [/row "Dana Whitford \| Editor"\n\s+- button "Remove" \[e3\]/],
    says: ['a confirm: "Remove Dana Whitford?", answered OK'],
  },
  {
    what: 'like buttons told apart by their rows',
    page: 'dialogs.html',
    steps: [act({ click: 'Remove' })],
    saw: { removed: [] },
    says: ['e2 (Dana Whitfield Editor)', 'e4 (Greg Olsen Editor)'],
  },
  {
    what: 'a prompt given its text',
    page: 'dialogs.html',
    steps: [act({ click: 'Rename team', dialog: 'Falcons' })],
    saw: { name: 'Falcons' },
  },
  {
    what: 'a page that asks about unsaved changes, left',
    page: 'dialogs.html',
    steps: [act({ click: 'Start editing' }), act({ url: 'SITE/late-next.html' })],
    says: ['Choose seats'],
  },
  {
    what: 'a link to a new tab: the tab is the agent’s, told with its page',
    page: 'windows.html',
    steps: [act({ click: 'Open seats in a new tab' })],
    says: ['It opened w2', '## w2', 'button "Seat 12A"'],
  },
  {
    what: 'a window the page opens, at once and after its server answered',
    page: 'windows.html',
    steps: [
      act({ click: 'Sign in with a provider' }),
      act({ tab: 'w1', click: 'Export and open' }),
    ],
    saw: { popup: 'opened', late: 'opened' },
    first: ['It opened w2'],
    says: ['It opened w3'],
  },
  {
    what: 'a file the page sends down, by its name',
    page: 'windows.html',
    steps: [act({ click: 'Download report' })],
    says: ['a download began: report.csv'],
  },
  {
    what: 'an error of a local page and a request that failed',
    page: 'broken.html',
    steps: [act({ click: 'Save draft' })],
    says: ['an error in the page: TypeError', 'a request failed: POST /api/draft 404'],
  },
]
