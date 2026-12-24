import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { Live } from '@/features/live';
import { LANDING, onSite, type WalkStep } from '@/shared/config';
import './Walk.css';

/** How far ahead of the section its screens are asked for: a tab pressed finds its own there. */
const AHEAD = '1200px';

/** Whether the section is near enough to be shown soon; once it was, it stays so. */
function useNear() {
  const at = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const node = at.current;
    if (!node || near) return;
    const watch = new IntersectionObserver(([entry]) => entry?.isIntersecting && setNear(true), { rootMargin: AHEAD });
    watch.observe(node);
    return () => watch.disconnect();
  }, [near]);
  return { at, near };
}

/** The product at one place: its own screen, or its picture. */
function Shot({ step }: { step: WalkStep }) {
  if ('live' in step) return <Live frame={step.live} />;
  const { src, alt, width, height } = step.image;
  return <img src={onSite(src)} alt={alt} width={width} height={height} decoding="async" />;
}

/** What happens at a place, and the way to read of it. */
const Says = ({ step }: { step: WalkStep }) => (
  <p className="walk-says">
    {step.text} {step.link && <a href={onSite(step.link.href)}>{step.link.label}</a>}
  </p>
);

/** One piece of work followed from place to place: a tab a place, what happens there in one line,
 *  and the product there, every screen in the page before its tab is pressed. The arrows go between
 *  tabs. A narrow page has no room for a window's words: it lists the places and what each is for. */
export function Walk() {
  const { walk } = LANDING;
  const id = useId();
  // The first screen of a wide page is the first place already: the work goes on from there.
  const [at, setAt] = useState(LANDING.hero.window ? 1 : 0);
  // Watched where the screens are: a narrow page does not draw them, so it never asks for them.
  const { at: shots, near } = useNear();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const step = walk?.steps[at];
  if (!walk || !step) return null;
  const go = (event: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!by) return;
    event.preventDefault();
    const next = (at + by + walk.steps.length) % walk.steps.length;
    setAt(next);
    tabs.current[next]?.focus();
  };
  return (
    <section className="walk wrap" aria-labelledby={`${id}-title`}>
      <header className="walk-head">
        <h2 id={`${id}-title`} className="big">{walk.title}</h2>
        <p>{walk.lede}</p>
      </header>
      <ol className="walk-list">
        {walk.steps.map((each) => (
          <li key={each.place}>
            <h3>{each.place}</h3>
            <Says step={each} />
          </li>
        ))}
      </ol>
      <div ref={shots} className="walk-wide">
        <div className="walk-tabs" role="tablist" aria-labelledby={`${id}-title`} onKeyDown={go}>
          {walk.steps.map((each, index) => (
            <button
              key={each.place}
              ref={(node) => void (tabs.current[index] = node)}
              type="button"
              role="tab"
              id={`${id}-tab-${index}`}
              aria-selected={index === at}
              aria-controls={`${id}-panel`}
              tabIndex={index === at ? 0 : -1}
              onClick={() => setAt(index)}
            >
              {each.place}
            </button>
          ))}
        </div>
        <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${at}`}>
          <Says step={step} />
          <div className="walk-shot">
            {near &&
              walk.steps.map((each, index) => (
                <div key={each.place} className="walk-screen" data-on={index === at || undefined} inert={index !== at}>
                  <Shot step={each} />
                </div>
              ))}
          </div>
        </div>
      </div>
    </section>
  );
}
