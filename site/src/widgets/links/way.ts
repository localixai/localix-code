/** The lines between the places and the computer, and the letters that go along them. All of it is
 *  in shares of the drawing's box, so one drawing fits every width. Pure. */
export interface Point {
  x: number;
  y: number;
}

/** The line of place `at` of `count`: from under it down to the computer, each to its own spot. */
export function lineOf(at: number, count: number): [Point, Point, Point, Point] {
  const x = (at + 0.5) / count;
  const end = 0.5 + (x - 0.5) * 0.22;
  return [
    { x, y: 0 },
    { x, y: 0.55 },
    { x: end, y: 0.45 },
    { x: end, y: 1 },
  ];
}

/** The middle of the lines that go through the relay, across: where the relay stands on them. */
export function relayAt(relayed: readonly boolean[]): number {
  const middles = relayed.flatMap((through, at) => (through ? [pointOn(lineOf(at, relayed.length), 0.5).x] : []));
  return middles.reduce((sum, x) => sum + x, 0) / Math.max(middles.length, 1);
}

export function pointOn([a, b, c, d]: [Point, Point, Point, Point], t: number): Point {
  const u = 1 - t;
  const of = (p: number, q: number, r: number, s: number) => u * u * u * p + 3 * u * u * t * q + 3 * u * t * t * r + t * t * t * s;
  return { x: of(a.x, b.x, c.x, d.x), y: of(a.y, b.y, c.y, d.y) };
}

/** How long one letter is on its way, and how far it is from the one before it, in pixels. */
export const TRIP_MS = 1300;
const APART = 15;
const STEPS = 32;

/** The box the lines are drawn in, in pixels. */
export interface Box {
  width: number;
  height: number;
}

/** Words on their way along one line. */
export interface Train {
  line: number;
  words: string;
  /** To the computer, or from it. */
  home: boolean;
  start: number;
}

/** How long `words` take from end to end; the shortest line is the straight one, as long as the
 *  box is high. */
export const lastsMs = (words: string, height: number): number =>
  TRIP_MS * (1 + (words.length * APART) / Math.max(height, 1));

export interface Letter extends Point {
  shows: string;
  sealed: boolean;
  /** 0 to 1: it comes out of one end and goes into the other. */
  seen: number;
}

const HEX = '0123456789abcdef';
const EDGE = 0.18;

/** The line as points in pixels, each with how far along it is. */
function measured(line: ReturnType<typeof lineOf>, { width, height }: Box) {
  let far = 0;
  let last: Point | undefined;
  return Array.from({ length: STEPS + 1 }, (_, step) => {
    const { x, y } = pointOn(line, step / STEPS);
    const at = { x: x * width, y: y * height };
    if (last) far += Math.hypot(at.x - last.x, at.y - last.y);
    last = at;
    return { ...at, far };
  });
}

/** The letters of `train` that are on the line at `now`, evenly apart and read from the top down;
 *  through the relay they are sealed but at the two ends, where the keys are. */
export function lettersOf(train: Train, count: number, relayed: boolean, box: Box, now: number): Letter[] {
  const points = measured(lineOf(train.line, count), box);
  const long = points.at(-1)?.far ?? 0;
  if (long === 0) return [];
  const gone = ((now - train.start) / TRIP_MS) * long;
  const words = train.home ? [...train.words].reverse() : [...train.words];
  return words.flatMap((letter, index) => {
    const t = (gone - index * APART) / long;
    if (letter === ' ' || t <= 0 || t >= 1) return [];
    const far = (train.home ? t : 1 - t) * long;
    const next = points.findIndex((point) => point.far >= far);
    const [a, b] = [points[next - 1], points[next]];
    if (!a || !b) return [];
    const part = (far - a.far) / (b.far - a.far || 1);
    const sealed = relayed && t > EDGE && t < 1 - EDGE;
    const code = letter.charCodeAt(0) * 7 + index * 13 + Math.floor(t * 9) * 5;
    return [
      {
        x: a.x + (b.x - a.x) * part,
        y: a.y + (b.y - a.y) * part,
        sealed,
        shows: sealed ? HEX.charAt(code % 16) : letter,
        seen: Math.min(1, t / 0.07, (1 - t) / 0.07),
      },
    ];
  });
}
