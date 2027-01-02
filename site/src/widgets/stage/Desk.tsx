import { useEffect, useRef, useState } from 'react';
import { Live, useMoment } from '@/features/live';
import { onSite, type Desk as DeskContent } from '@/shared/config';
import './Desk.css';

/** Whether it is on the screen now: a story nobody sees waits. */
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

/** The story, a step at a time: by the clock, and by what is pressed in the screen. An app the reader picks stays in front. */
function useStory({ steps }: DeskContent, seen: boolean) {
  const screen = useMoment();
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const step = steps[at] ?? steps[0];
  const there = screen.moment !== null;
  useEffect(() => {
    if (there && step) screen.say({ show: step.moment });
  }, [there, at]);
  useEffect(() => {
    if (!there || !seen || step?.ms === undefined) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setTimeout(() => setAt(at + 1), step.ms);
    return () => clearTimeout(timer);
  }, [there, seen, at]);
  // What is pressed in the screen leads on: to the next step that shows what it came to.
  useEffect(() => {
    if (!there || screen.moment === step?.moment) return;
    const next = steps.findIndex(({ moment }, index) => index > at && moment === screen.moment);
    if (next >= 0) setAt(next);
  }, [screen.moment]);
  return {
    page: screen.page,
    step,
    app: picked ?? step?.app ?? 0,
    isOver: at === steps.length - 1,
    pick: setPicked,
    again: () => {
      setPicked(null);
      setAt(0);
    },
  };
}

/**
 * The product over whatever the reader works in: the apps change, the chat at the edge of the screen stays. Its question is
 * answered there, by the reader or, after a while, by itself.
 */
export function Desk({ desk }: { desk: DeskContent }) {
  const { at, seen } = useSeen();
  const { page, step, app, isOver, pick, again } = useStory(desk, seen);
  return (
    <div ref={at} className="desk-scene">
      <p className="stage-says" aria-live="polite">
        {step?.says}{' '}
        {isOver && (
          <button type="button" onClick={again}>
            {desk.again}
          </button>
        )}
      </p>
      <div className="desk" role="group" aria-label={desk.label}>
        <div className="desk-bar" aria-hidden="true">
          <b>{desk.apps[app]?.name}</b>
          <span>File</span>
          <span>Edit</span>
          <span>View</span>
          <time>9:41</time>
        </div>
        {desk.apps.map(({ name, src, width, height }, index) => (
          <img key={name} className="desk-app" src={onSite(src)} alt="" width={width} height={height} data-on={index === app || undefined} decoding="async" />
        ))}
        <div className="desk-over">
          <Live frame={desk.over} page={page} />
        </div>
      </div>
      <div className="desk-apps" role="group" aria-label={desk.label}>
        {desk.apps.map(({ name }, index) => (
          <button key={name} type="button" aria-pressed={index === app} onClick={() => pick(index)}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
