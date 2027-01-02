import type { Block } from '@/shared/ui';

/** A link by its words. `href` is a route of this site (`/docs`) or an address. */
export type NavLink = { label: string; href: string };

/** What the whole site knows about itself: content/site.ts. */
export type SiteConfig = {
  /** The product's name: the titles' suffix, what a screen reader is told a link goes to. */
  name: string;
  /** The landing's <title> and its link preview's. */
  title: string;
  /** One or two sentences: the meta description, the link preview. */
  description: string;
  /** Where the site is published, with no trailing slash: canonical URLs, the sitemap. A path
   *  after the domain (`https://example.com/code`) builds the site to live under it: every page
   *  then links and loads under `/code/` (content/docs/deploy.md, "Under a path"). */
  url: string;
  /** The product's repository. */
  github: string;
  /** The repository this site's sources are in, when it is not the product's: where "Edit this
   *  page" goes, and where a docs link to a repository file points. */
  source?: string;
  /** The folder of that repository the site is in, when it is not its root (`site`): what a
   *  path under the site's root is given in a link to the repository. */
  sourceDir?: string;
  /** The builds a reader downloads, for a product that is an app: the page's first action is
   *  then the build for the reader's system, the first build when the system has none or is not
   *  known, and the install command is not shown. */
  downloads?: Build[];
  /** Every way to have the product, a tab each: the first screen's and the page end's action. */
  ways?: Way[];
  /** The install command, one tab per way in (a tab row shows only with several): the page's
   *  first action for a product with no builds to download. */
  install?: (readonly [label: string, command: string])[];
  /** The card every link preview shows, under public/: a PNG or a JPEG of 1200×630, or of the
   *  size given here when it is drawn larger (twice that, for a dense screen). */
  image: { path: string; alt: string; width?: number; height?: number };
  /** The bar over every page: its links, on the right, and the one action after them, a filled
   *  pill. On a phone only the first link and the action show. */
  bar: { brand?: { parent?: NavLink; label: string }; links: NavLink[]; action?: NavLink };
  /** Under every page: one line, links, and an optional ecosystem strip linking sibling sites. */
  footer: { note: string; links: NavLink[]; ecosystem?: { label?: string; links: NavLink[] } };
  /** Child sitemaps for a hub site. */
  sitemaps?: string[];
  /** Who makes the product, and the page of everything they make: signed first in the footer,
   *  before its line, and the way there from every page. */
  maker?: NavLink;
  /** Where a visitor can pay toward the work, a tip page: a cup in the bar, beside its links, and
   *  the last of the footer's links. `label` is what the footer reads and what a screen reader is
   *  told of the cup. */
  support?: NavLink;
  /** Usage statistics: Google Analytics 4, loaded only after a visitor's yes on a small card
   *  (content/docs/analytics.md). `ga4` is the web stream's measurement id (`G-…`), `notice` the
   *  card's one sentence, `privacy` the page that says what is collected, `linker` the other
   *  domains whose sites share the measurement id, so a visitor going between them stays one
   *  visitor. Without it the site has no card, no footer link and no tag. */
  analytics?: { ga4: string; notice: string; privacy?: string; linker?: string[] };
  /** An IndexNow key (8 to 128 letters, digits and dashes): the build serves it at /<key>.txt, so
   *  the site's pages can be announced to Bing, Yandex and the other IndexNow engines the moment
   *  they change (content/docs/site-config.md). */
  indexnow?: string;
  /** schema.org data for the landing. */
  jsonLd?: Record<string, unknown>;
  /** The opening of llms.txt, as markdown; the docs' list follows it. */
  llms: string;
};

/** A build of the product: the system it is for, the button's words, the file, what the build
 *  needs in a few words, and the words of the quiet link to it beside another build's button. */
export type Build = { os: 'macos' | 'linux' | 'windows'; label: string; href: string; note?: string; also: string };

/** What the page is read on. */
export type Device = 'mac' | 'linux' | 'windows' | 'phone' | 'other';

/** A way to have the product: the place, one line of what it is or needs, and the one thing to do,
 *  a link or a command to run. `on` is the readers it is shown to first. */
export type Way = { name: string; on?: Device[]; text: string } & ({ action: NavLink } | { command: string });

/** The docs' one table of contents: content/docs/nav.ts. A page is its file's name under
 *  content/docs without `.md`, reached at /docs/<name>; its title is its first heading and its
 *  description its first paragraph. */
export type DocsConfig = {
  /** The index at /docs. */
  index: { title: string; description: string };
  groups: { title: string; blurb: string; pages: string[] }[];
  /** Markdown under content/docs that is no page, and why: any other file there must be in a
   *  group, so a new doc is never left off the site unnoticed. */
  unlisted: Record<string, string>;
};

/** What a card shows beside its words. A picture or a video names its size in pixels, so its
 *  room is held before it loads. Files are under public/.
 *  - `terminal`: what a program printed, drawn from blocks (shared/ui's Panel);
 *  - `image`: a screenshot or a diagram, itself the link to the picture whole;
 *  - `video`: a short silent clip, played while it is in view;
 *  - `film`: a terminal session recorded with asciinema, played in a real terminal. */
export type Media =
  | { kind: 'terminal'; blocks: Block[]; label?: string }
  | { kind: 'image'; src: string; alt: string; width: number; height: number }
  | { kind: 'video'; src: string; label: string; width: number; height: number; poster?: string }
  | { kind: 'film'; src: string; label: string };

/** The product in stills of one size (in pixels, files under public/), each with the name its
 *  button carries; `label` says what the frame holds, for a reader who cannot see it. */
export type Tour = { label: string; width: number; height: number; scenes: { label: string; src: string; alt: string }[] };

/** A card of the landing: a claim, and beside it what shows it. `tag` is a small label over the
 *  title; `text` marks code with backticks; `links` say where to read more. With no `media` the
 *  words take the card's whole width. */
export type Card = { tag?: string; title: string; text: string; media?: Media; links?: NavLink[] };

/** A place the product runs: a picture of it there (a file under public/, with its size in
 *  pixels), its name, one line, and the way in. */
export type Place = { name: string; text: string; href: string; label: string; image: { src: string; alt: string; width: number; height: number } };

/** A screen of the product as a page of its own under public/ (`/live/phone.html`), at the size in
 *  pixels it was made for, and what it shows, in words. */
export type LiveFrame = {
  src: string;
  label: string;
  width: number;
  height: number;
  /** A screen that is pressed: what is said under it, by the moment it shows; `stray` answers a
   *  control that is only in the app, and `again` is the way back to the start. */
  says?: { moments: Record<string, string>; stray: string; again: string };
  /** A picture of it, shown until it comes. */
  still?: string;
};

/** A desk: the apps that are in front by turns, a picture of each (a file under public/, with its size in pixels), the product's own
 *  screen that stays over them, clear round what it draws, and the story: at each step an app, the screen's moment, how long
 *  it is seen (none: until something is pressed) and the words over it. */
export type Desk = {
  label: string;
  apps: { name: string; src: string; width: number; height: number }[];
  over: LiveFrame;
  steps: { app: number; moment: string; ms?: number; says: string }[];
  again: string;
};

/** One place of a walk: its tab, what happens there in a line, and the product there. */
export type WalkStep = { place: string; text: string; link?: NavLink } & (
  | { live: LiveFrame }
  | { image: { src: string; alt: string; width: number; height: number } }
);

/** The landing: content/landing.ts. `code` between backticks in a text is drawn as code. A
 *  section left out is not drawn. */
export type LandingContent = {
  hero: {
    /** The headline: an optional first word on a chip, what follows it unbroken (a comma), and
     *  the rest. */
    /** `before`, then `chip` on the white chip with `after` (a comma) kept beside it, then
     *  `rest`. Every part but `rest` is optional: a headline with no chip is `rest` alone. */
    title: { before?: string; chip?: string; after?: string; rest: string };
    lede: string;
    /** The small line under the first action; it takes [links](/docs). */
    under?: string;
    /** Other ways in, as outlined actions beside the download. */
    links?: NavLink[];
    /** A recorded terminal session (asciinema v3) under public/, and what it shows, in words. */
    film?: { src: string; label: string };
    /** The product's window in a few stills, for a product that is an app; shown instead of the
     *  recording when both are given. */
    tour?: Tour;
    /** A picture in the demo's place (a file under public/, with its size in pixels); a hero
     *  shows one demo, the picture when it is set. */
    picture?: { src: string; alt: string; width: number; height: number };
    /** The product live on a phone. The first screen is then the large one (widgets/stage): the
     *  headline breaks where `title.rest` has a line break, and `picture`, `tour` and `film` are
     *  not shown. */
    live?: LiveFrame;
    /** The same story in the product's window, for a page wide enough to show one: `live` is then
     *  for a narrower page alone. */
    window?: LiveFrame;
    /** The product over other apps, on a desk whose apps change under it. It is the first screen's scene then, and `live`
     *  and `window` are shown in the section after it (`pair`). */
    desk?: Desk;
    /** What the product works with, as a row of icons (files under public/, black on nothing) and
     *  the words after them. */
    works?: { label: string; items: { name: string; icon: string }[]; more: string };
  };
  /** The same work on two devices, as a section of its own, where the first screen is the desk's. */
  pair?: { title: string; lede: string };
  /** One piece of work followed through the places the product runs. */
  walk?: { title: string; lede: string; steps: WalkStep[] };
  /** Every place the product runs, joined to the computer the work is on: what each says there, and
   *  the answer that comes to all. */
  links?: {
    title: string;
    lede: string;
    more: NavLink;
    computer: { name: string; waits: string };
    relay: string;
    places: {
      name: string;
      shape: 'mac' | 'over' | 'code' | 'chrome' | 'notes' | 'design' | 'phone' | 'web';
      /** Its line goes through the relay, sealed. */
      relayed: boolean;
      sends: string;
      answer: string;
      text: string;
      link: NavLink;
    }[];
  };
  /** What passes between two ends, and what the one between them sees of it. */
  wire?: { title: string; text: string; link: NavLink; ends: [string, string]; between: { name: string; sees: string } };
  /** Three facts anyone can check. */
  facts?: { value: string; text: string }[];
  /** Where the product runs, as a row of equal links under the hero: a picture of it there,
   *  its name, one line and the way in (`label`, at `href`). */
  places?: { title: string; aside?: string; items: Place[] };
  /** The cards, one sliding over another under their heading. `aside` is the short line at the
   *  heading's right. */
  loop?: { title: string; aside?: string; cards: Card[] };
  /** The docs as columns, a column a group of content/docs/nav.ts, a row a page. */
  docs?: { title: string };
  /** The latest releases, read from CHANGELOG.md; `more` is the link at the heading's right. */
  releases?: { title: string; more?: NavLink };
  /** Contextual links to sibling products or libraries, shown above the closing steps. */
  related?: { title: string; aside?: string; items: RelatedItem[] };
  /** The page's end: how to start, in numbered steps, and where to go; the first link is the
   *  filled action, unless the site has `downloads`: then the download is, before the links. Its
   *  address on the page is `#start`. */
  closing: { title: string; aside?: string; steps: { title: string; text: string }[]; links: NavLink[] };
};

/** A related product or library linked from the landing. */
export type RelatedItem = { name: string; text: string; href: string; label?: string };
