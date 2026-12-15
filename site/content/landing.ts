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
    text: 'Each session is a chat with an agent beside its terminals, the files and pages it opens and its cards on the board, and what it opens stays in it. Claude Code, Codex, OpenCode or any ACP agent talks in the chat; any command-line agent runs in a terminal as its maker ships it. Switch sessions and projects in a keystroke: each comes back as you left it.',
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
    title: 'No model inside, one sign-in',
    text: 'A small app on the system’s own WebView, no Electron, and localixd, the program that runs the agents you already use. You sign in once with your Localix ID; localixd keeps the sign-in for the app, VS Code and Chrome on your Mac, and nothing listens on the network.',
    links: [{ href: `${DOCS}/security`, label: 'Security' }],
    media: terminal(
      [
        {
          grid: [
            [['hi', 'The app'], ['dim', 'about 5 MB on macOS, signed and notarized']],
            [['hi', 'Models'], ['dim', 'none inside: it calls no model and knows no agent']],
            [['hi', 'Account'], ['dim', 'Localix ID, through GitHub or Google']],
            [['hi', 'Network'], ['dim', 'localixd on your own user’s socket and the loopback']],
            [['hi', 'License'], ['dim', 'MIT']],
          ],
        },
      ],
      'What the app is made of: about 5 megabytes, no model inside, a Localix ID sign-in, nothing listening on the network, MIT-licensed',
    ),
  },
];

const landing: LandingContent = {
  hero: {
    title: { rest: 'The native workspace for many coding agents at once' },
    lede: 'A session per task for Claude Code, Codex or any ACP agent: the chat beside its terminals, files and Git. In the app, in VS Code, in Chrome and on Android.',
    under: 'Free and open source, MIT',
    links: [{ label: 'Get started', href: `${DOCS}/getting-started` }],
    picture: {
      src: '/shots/places.jpg',
      alt: 'Localix Code in four places: the app’s window, VS Code and an Android phone on the same shop’s project, where the agent added a promo code, edited two files and ran the tests, and Chrome beside a booking form the agent filled in',
      width: 2400,
      height: 1500,
    },
  },
  places: {
    title: 'Wherever you work',
    aside: 'One chat, four places, one daemon underneath',
    items: [
      { name: 'The app', text: 'Every project and its sessions in one native window, on macOS.', label: 'Download', href: '#start', image: { src: '/shots/window.jpg', alt: SHOTS.window, ...SHOT } },
      { name: 'VS Code', text: 'The same chat beside your code, in VS Code, Cursor and Windsurf.', label: 'The extension', href: `${GITHUB}#localix-code-for-vs-code`, image: { src: '/shots/vscode.jpg', alt: SHOTS.vscode, ...PLACE } },
      { name: 'Chrome', text: 'Beside any page in the side panel: it reads, fills in and clicks.', label: 'Localix Code for Chrome', href: `${DOCS}/chrome`, image: { src: '/shots/chrome.jpg', alt: SHOTS.chrome, ...PLACE } },
      { name: 'Android', text: 'Your chats on the phone, with a server on the phone itself.', label: 'Localix Code for Android', href: `${DOCS}/phone`, image: { src: '/shots/phone.jpg', alt: SHOTS.phone, ...SHOT } },
    ],
  },
  loop: {
    title: 'Built for many tasks at once',
    aside: 'Four things the window does',
    cards: CARDS,
  },
  docs: { title: 'Documentation' },
  closing: {
    title: 'Start in three steps',
    aside: 'Free · MIT license',
    steps: [
      { title: 'Install', text: `The download, or [one line in a terminal](${DOCS}/getting-started). The app sets up localixd for you.` },
      { title: 'Sign in', text: 'With your Localix ID, through GitHub or Google: one account for every Localix product.' },
      { title: 'Start a work session', text: 'Open a folder (⌘O), then start a chat with an agent you have installed: it opens in a work session of the project.' },
    ],
    links: [
      { label: 'Get started', href: `${DOCS}/getting-started` },
      { label: 'Source on GitHub', href: GITHUB },
    ],
  },
};

export default landing;
