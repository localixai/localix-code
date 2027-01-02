import { useEffect, useRef, useState } from 'react';
import { Live } from '@/features/live';
import { onSite, type Desk as DeskContent } from '@/shared/config';
import './Desk.css';

/** What the film says of itself: its words with their times, once; where it is now. */
type Film = { words: readonly (readonly [at: number, word: string])[]; long: number };

/** Whether it is on the screen now: a film nobody sees waits. */
function useSeen() {
  const at = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = at.current;
    if (!node) return;
    const watch = new IntersectionObserver(([entry]) => setSeen(entry?.isIntersecting ?? false), { threshold: 0.3 });
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  return { at, seen };
}

/** The film in its own page (`film-play.js` in the catalogue): played while it is seen, unless the reader stopped it or wants nothing to move. */
function useFilm(seen: boolean) {
  const page = useRef<HTMLIFrameElement>(null);
  const [film, setFilm] = useState<Film | null>(null);
  const [now, setNow] = useState(0);
  const [stopped, setStopped] = useState(false);
  const say = (what: { play: boolean } | { seek: number } | { where: true }) => page.current?.contentWindow?.postMessage(what, '*');
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) setStopped(true);
    const hear = ({ source, data }: MessageEvent) => {
      if (source !== page.current?.contentWindow || data?.film !== true) return;
      if (Array.isArray(data.words)) setFilm({ words: data.words, long: data.long });
      if (typeof data.at === 'number') setNow(data.at);
    };
    addEventListener('message', hear);
    // It may have spoken before anyone listened.
    say({ where: true });
    return () => removeEventListener('message', hear);
  }, []);
  useEffect(() => {
    if (film) say({ play: seen && !stopped });
  }, [film, seen, stopped]);
  return { page, film, now, stopped, setStopped, seek: (to: number) => say({ seek: to }) };
}

/** When each part of the story begins, and when it is over. */
const partsOf = ({ words, long }: Film, { parts }: DeskContent) => {
  const begins = parts.map(({ from }) => words.find(([, word]) => word === from)?.[0] ?? 0);
  return begins.map((begin, index) => [index === 0 ? 0 : begin, begins[index + 1] ?? long] as const);
};

/**
 * The product over whatever the reader works in: a film of the real one, as it moves, over apps that change under it. Its parts
 * stand over it with their time running, and a press on one goes there.
 */
export function Desk({ desk }: { desk: DeskContent }) {
  const { at, seen } = useSeen();
  const { page, film, now, stopped, setStopped, seek } = useFilm(seen);
  const said = film?.words.filter(([time]) => time <= now).map(([, word]) => word) ?? [];
  const app = Math.max(0, desk.apps.findIndex(({ name }) => name === [...said].reverse().find((word) => desk.apps.some((each) => each.name === word))));
  const times = film ? partsOf(film, desk) : [];
  // Who wants nothing to move has the question before them from the start, and not an empty edge.
  useEffect(() => {
    if (film && stopped) seek((times[0]?.[1] ?? 0) - 400);
  }, [film]);
  return (
    <div ref={at} className="desk-scene">
      <div className="desk-parts">
        {desk.parts.map(({ from, says }, index) => {
          const [begin = 0, end = 1] = times[index] ?? [];
          const done = Math.min(1, Math.max(0, (now - begin) / (end - begin)));
          const isNow = film !== null && now >= begin && now < end;
          return (
            <button key={from} type="button" aria-current={isNow || undefined} disabled={!film} onClick={() => seek(stopped ? end - 400 : begin)}>
              <i aria-hidden="true">
                <i style={{ transform: `scaleX(${film ? done : 0})` }} />
              </i>
              {says}
            </button>
          );
        })}
        <button type="button" className="desk-stop" aria-label={stopped ? desk.play : desk.stop} onClick={() => setStopped(!stopped)}>
          <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true">
            {stopped ? <path d="M4.5 2.8v10.4L13 8z" /> : <path d="M4 3h2.6v10H4zM9.4 3H12v10H9.4z" />}
          </svg>
        </button>
      </div>
      <div className="desk" role="img" aria-label={desk.label}>
        <div className="desk-bar">
          <b>{desk.apps[app]?.name}</b>
          <span>File</span>
          <span>Edit</span>
          <span>View</span>
          <time>9:41</time>
        </div>
        {desk.apps.map(({ name, src, width, height }, index) => (
          <img key={name} className="desk-app" src={onSite(src)} alt="" width={width} height={height} data-on={index === app || undefined} decoding="async" />
        ))}
        <div className="desk-over" data-there={film ? '' : undefined}>
          <Live frame={desk.over} page={page} isSeenOnly />
        </div>
      </div>
    </div>
  );
}
