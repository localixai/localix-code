import type { Block, Card, LandingContent, Media } from '@/shared/config';

// The landing's words. The design is the template's; this file is the site's. The stills are
// the app's own window; what a terminal shows here was printed by the app, from real calls.
const DOCS = '/docs';
const GITHUB = 'https://github.com/localixai/localix-code';

const terminal = (blocks: Block[], label: string): Media => ({ kind: 'terminal', blocks, label });
/** The window's stills, all of one size (brand/code-landing/scene.mjs takes them from the real
 *  page on one shop's project): what each shows, in words. */
const SHOT = { width: 1920, height: 1200 };
/** The editor's and the browser's pictures, of their own size. */
const PLACE = { width: 1720, height: 1134 };
const SHOTS = {
  window:
    'A Localix Code window on a shop’s project: the project’s files on the left, cart.ts open in the centre with the agent’s promo code on line 20, and on the right the chat where Claude Code read three files, edited two and ran the tests',
  chat: 'A work session’s chat: Claude Code searched the cart’s code, read three files, edited two and ran the tests, then said what changed, with the two changed files and their lines under its answer',
  board: 'The project’s board: cards in Backlog, Todo, Doing, Review and Done, with the agent’s chat beside it',
  git: 'Git beside the chat: the branch’s two changed files on the left and cart.ts’s diff in a tab, the agent’s promo code added to total()',
  chrome:
    'Localix Code in Chrome’s side panel beside a booking form: the agent filled in the form, picked the destination from its list, submitted it, and reports the confirmation the page shows',
  phone: 'Localix Code on an Android phone: the same chat, with the agent’s edits, the test run and the two changed files',
  vscode: 'The same chat in VS Code: the explorer on the left, cart.ts with the agent’s edit in the centre, and the Localix Code chat in the Secondary Side Bar after it edited two files and ran the tests',
};
const shot = (name: keyof typeof SHOTS): Media => ({ kind: 'image', src: `/shots/${name}.jpg`, alt: SHOTS[name], ...SHOT });

const CARDS: Card[] = [
  {
    tag: 'Sessions',
    title: 'One work session per task, as many as you run',
    text: 'Each session is a chat with an agent beside the terminals, files and web pages it opens, and what it opens stays in it. Claude Code, Codex or any ACP agent talks in the chat; any command-line agent runs in a terminal as its maker ships it. Switch sessions and projects in a keystroke: each comes back as you left it.',
    links: [{ href: `${DOCS}/terminals`, label: 'Terminals and sessions' }],
    media: shot('chat'),
  },
  {
    tag: 'Board',
    title: 'Work handed out card by card',
    text: 'The project’s kanban, kept by localixd, so every window and device sees the same one. Hand a card to an agent and it starts in a chat beside the board; what it hands in comes back to Review, and only you accept.',
    links: [{ href: `${DOCS}/board`, label: 'The board' }],
    media: shot('board'),
  },
  {
    tag: 'Projects',
    title: 'A project is a folder, and it opens as you left it',
    text: 'Its sessions, tabs, history and board are its own, even after a restart. The tree and the branch’s changes are live as an agent works, and a file or its diff opens in a tab beside the chat.',
    links: [
      { href: `${DOCS}/projects`, label: 'Projects' },
      { href: `${DOCS}/files`, label: 'Files and the editor' },
    ],
    media: shot('git'),
  },
  {
    tag: 'Native',
    title: 'Your machine, no model inside',
    text: 'A small app on the system’s own WebView, no Electron, and localixd, the program on your machine that runs the agents you already use. Your projects, terminals and the agents’ credentials stay on that machine.',
    links: [
      { href: `${DOCS}/security`, label: 'Security' },
      { href: `${DOCS}/sync`, label: 'How devices sync' },
    ],
    media: terminal(
      [
        {
          grid: [
            [['hi', 'The app'], ['dim', 'about 5 MB on macOS, signed and notarized']],
            [['hi', 'Models'], ['dim', 'none inside: it calls no model and knows no agent']],
            [['hi', 'Network'], ['dim', 'localixd on your own user’s socket and the loopback']],
            [['hi', 'License'], ['dim', 'MIT']],
          ],
        },
      ],
      'What the app is made of: about 5 megabytes, no model inside, localixd on your own user’s socket and the loopback, MIT-licensed',
    ),
  },
];

const landing: LandingContent = {
  hero: {
    title: { rest: 'Your coding agents on your machines' },
    lede: 'Give each task a work session, with the agent’s chat beside its terminals, files and changes. On the Mac, in a browser, on Android, in VS Code and in Chrome.',
    under: 'Free and open source, MIT',
    links: [{ label: 'Get started', href: `${DOCS}/getting-started` }],
    picture: {
      src: '/shots/places.jpg',
      alt: 'Localix Code on the Mac, in VS Code and on an Android phone, on the same shop’s project, where the agent added a promo code, edited two files and ran the tests, and in Chrome beside a booking form the agent filled in',
      width: 2400,
      height: 1500,
    },
  },
  places: {
    title: 'Where you can work',
    aside: 'Each talks to localixd on the machine that runs your agents',
    items: [
      { name: 'Mac', text: 'Agents, terminals, files, Git and web pages in one window.', label: 'Download', href: '#start', image: { src: '/shots/window.jpg', alt: SHOTS.window, ...SHOT } },
      { name: 'VS Code', text: 'An agent beside your code, your selection and a failed test.', label: 'Localix Code for VS Code', href: `${DOCS}/vscode`, image: { src: '/shots/vscode.jpg', alt: SHOTS.vscode, ...PLACE } },
      { name: 'Chrome', text: 'Ask about the page you are on, and let an agent work in it.', label: 'Localix Code for Chrome', href: `${DOCS}/chrome`, image: { src: '/shots/chrome.jpg', alt: SHOTS.chrome, ...PLACE } },
      { name: 'Android', text: 'Agents running on the phone itself, in Ubuntu inside the app.', label: 'Your Android as a server', href: `${DOCS}/android-server`, image: { src: '/shots/phone.jpg', alt: SHOTS.phone, ...SHOT } },
    ],
  },
  loop: {
    title: 'Give each task its own work session',
    aside: 'Four things the window does',
    cards: CARDS,
  },
  docs: { title: 'Documentation' },
  closing: {
    title: 'Start in three steps',
    aside: 'Free · MIT license',
    steps: [
      { title: 'Install', text: `The download, or [one line in a terminal](${DOCS}/mac). The app sets up localixd for you.` },
      { title: 'Connect an agent', text: `Pick an agent you already use in the chat’s model picker, or add any ACP agent by its command ([Connecting agents](${DOCS}/agents)).` },
      { title: 'Start a work session', text: 'Open a folder (⌘O) and give the agent a task. Give the next task its own session (⌥⌘N).' },
    ],
    links: [
      { label: 'Get started', href: `${DOCS}/getting-started` },
      { label: 'Source on GitHub', href: GITHUB },
    ],
  },
};

export default landing;
