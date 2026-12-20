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
    'A travel site’s cancellation rules in Chrome, with the Localix Code side panel explaining that a Suite booked 10 days out can still be cancelled for free and that today is the last day to move the dates for free',
  phone: 'Localix Code on an Android phone: the same work session, with the agent’s edits, the test run and the two changed files',
  mobile:
    'Three Android screens of Localix Code: switching to another computer with the projects below, the agent’s finished answer with its tests, and the review of the cart’s changes',
  vscode: 'The same chat in VS Code: the explorer on the left, cart.ts with the agent’s edit in the centre, and the Localix Code chat in the Secondary Side Bar after it edited two files and ran the tests',
  computers:
    'The Computers page of Localix Code: two computers online, the MacBook Pro in use with its projects and a build server to switch to',
};
const shot = (name: keyof typeof SHOTS): Media => ({ kind: 'image', src: `/shots/${name}.webp`, alt: SHOTS[name], ...SHOT });

const CARDS: Card[] = [
  {
    tag: 'Yours',
    title: 'Your machine, no model inside',
    text: 'Agents run where your code is. Your projects, terminals and the agents’ sign-ins stay on that machine: the app calls no model itself and keeps no copy of your code.',
    links: [{ href: `${DOCS}/security`, label: 'Security' }],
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
  {
    tag: 'Agents',
    title: 'The agents you already use',
    text: 'Claude Code, Codex, Antigravity, GitHub Copilot, OpenCode or any ACP agent talks in the chat, on the plan you already pay for. Any other command-line agent runs in a terminal as its maker ships it.',
    links: [{ href: `${DOCS}/agents`, label: 'Connecting agents' }],
    media: shot('chat'),
  },
  {
    tag: 'Sessions',
    title: 'One work session per task',
    text: 'Each task gets its own chat beside its terminals, files and changes. Run several at once, or hand them out as cards of the project’s board; each comes back as you left it.',
    links: [
      { href: `${DOCS}/terminals`, label: 'Terminals and sessions' },
      { href: `${DOCS}/board`, label: 'The board' },
    ],
    media: shot('board'),
  },
  {
    tag: 'Devices',
    title: 'All your computers, every device',
    text: 'Add each computer that runs your agents and switch between them in one window, or reach them from any MCP client over HTTPS. Sign in on another device and the work is there: the agent keeps running where it runs, and what passes between devices is end-to-end encrypted.',
    links: [
      { href: `${DOCS}/devices`, label: 'Connect another device' },
      { href: `${DOCS}/mcp`, label: 'Remote MCP' },
      { href: `${DOCS}/sync`, label: 'How devices sync' },
    ],
    media: shot('phone'),
  },
];

const landing: LandingContent = {
  hero: {
    title: { rest: 'Start anywhere. Finish anywhere.' },
    lede: 'Run Claude Code, Codex, Antigravity or any ACP agent on your own computers. Start a task on your Mac, answer the agent from your phone and review the changes in a browser, VS Code or Chrome.',
    under: 'Free and open source, MIT',
    links: [
      { label: 'Get started', href: `${DOCS}/getting-started` },
      { label: 'Open in a browser', href: 'https://code.localix.ai' },
    ],
    picture: {
      src: '/shots/places.webp',
      alt: 'Localix Code on the Mac, in VS Code and on an Android phone, on the same shop’s project, where the agent added a promo code, edited two files and ran the tests, and in Chrome beside a travel site’s cancellation rules',
      width: 2400,
      height: 1500,
    },
  },
  places: {
    title: 'Where you can work',
    aside: 'Each talks to localixd on the machine that runs your agents',
    items: [
      { name: 'Mac', text: 'Agents, terminals, files, diffs, Git and the project board in one window.', label: 'Download', href: '#start', image: { src: '/shots/window.webp', alt: SHOTS.window, ...SHOT } },
      { name: 'Web', text: 'The same window in any browser, connected to your computers.', label: 'Open code.localix.ai', href: 'https://code.localix.ai', image: { src: '/shots/computers.webp', alt: SHOTS.computers, ...SHOT } },
      { name: 'VS Code', text: 'An agent beside your code, your selection and a failed test.', label: 'Localix Code for VS Code', href: `${DOCS}/vscode`, image: { src: '/shots/vscode.webp', alt: SHOTS.vscode, ...PLACE } },
      { name: 'Chrome', text: 'Ask about the page you are on, and let an agent work in it.', label: 'Localix Code for Chrome', href: `${DOCS}/chrome`, image: { src: '/shots/chrome.webp', alt: SHOTS.chrome, ...SHOT } },
      { name: 'Android', text: 'Switch computers, answer agents and review changes; or run agents on the phone itself, in Ubuntu inside the app.', label: 'Localix Code on Android', href: `${DOCS}/phone`, image: { src: '/shots/mobile.webp', alt: SHOTS.mobile, ...SHOT } },
    ],
  },
  loop: {
    title: 'Why Localix Code',
    aside: 'Four reasons',
    cards: CARDS,
  },
  docs: { title: 'Documentation' },
  related: {
    title: 'Part of Localix Lab',
    aside: 'Tools and libraries built alongside Localix Code',
    items: [
      { name: 'Localix CLI', text: 'Lightweight, fast coding agent for your terminal, editor and CI.', href: 'https://localix.ai/cli' },
      { name: 'localix-twin', text: 'Give your AI agent its own macOS, Linux, Android or iOS screen.', href: 'https://localix.ai/twin' },
      { name: 'Claude Code plugins', text: 'Session routing, token savings, check loops and automated app testing.', href: 'https://localix.ai/plugins' },
      { name: 'flowdown', text: 'The streaming Markdown renderer behind Localix Code replies.', href: 'https://localix.ai/flowdown' },
    ],
  },
  closing: {
    title: 'Start in three steps',
    aside: 'Free · MIT license',
    steps: [
      { title: 'Install', text: `The download, or [one line in a terminal](${DOCS}/mac). The app sets up localixd for you.` },
      { title: 'Sign in and pick an agent', text: `Sign in with GitHub or Google, then pick an agent you already use in the chat’s model picker, or add any ACP agent by its command ([Connecting agents](${DOCS}/agents)).` },
      { title: 'Start a work session', text: 'Open a folder (⌘O) and give the agent a task. Give the next task its own session (⌥⌘N).' },
    ],
    links: [
      { label: 'Get started', href: `${DOCS}/getting-started` },
      { label: 'Open in a browser', href: 'https://code.localix.ai' },
      { label: 'Source on GitHub', href: GITHUB },
    ],
  },
};

export default landing;
