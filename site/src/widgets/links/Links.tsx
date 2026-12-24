import { useRef } from 'react';
import { LANDING, onSite } from '@/shared/config';
import { Drawing } from './Drawing';
import { LETTERS, useRound } from './useRound';
import { lineOf, relayAt } from './way';
import './Links.css';

/** A place's line as a path of a box a hundred wide and high. */
const pathOf = (at: number, count: number) => {
  const [a, b, c, d] = lineOf(at, count).map(({ x, y }) => `${x * 100} ${y * 100}`);
  return `M${a}C${b} ${c} ${d}`;
};

/** Every place the product runs, joined to the one computer the work is on: what one says goes down
 *  its line, and the answer comes to all. A line through the relay carries it sealed. */
export function Links() {
  const { links } = LANDING;
  return links ? <LinksOf {...links} /> : null;
}

function LinksOf({ title, lede, more, places, computer, relay }: NonNullable<typeof LANDING.links>) {
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const { at, phase, stopped, choose, toggle } = useRound(places, root, field);
  const place = places[at];
  if (!place) return null;
  const told = { sends: computer.waits, works: place.sends, answers: place.answer, rests: place.answer }[phase];
  return (
    <section className="links wrap" aria-labelledby="links-title">
      <header className="links-head">
        <h2 id="links-title" className="big">{title}</h2>
        <p>
          {lede} <a href={onSite(more.href)}>{more.label}</a>
        </p>
      </header>
      <div ref={root} className="links-map" data-phase={phase}>
        <ul className="links-places" style={{ gridTemplateColumns: `repeat(${places.length}, minmax(0, 1fr))` }}>
          {places.map((each, index) => (
            <li key={each.name}>
              <button type="button" aria-pressed={index === at} onClick={() => choose(index)}>
                <Drawing shape={each.shape} />
                {each.name}
              </button>
            </li>
          ))}
        </ul>
        <div className="links-lines">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {places.map((each, index) => (
              <path key={each.name} d={pathOf(index, places.length)} data-on={index === at || undefined} data-relayed={each.relayed || undefined} />
            ))}
          </svg>
          <div ref={field} className="links-letters" aria-hidden="true">
            {Array.from({ length: LETTERS }, (_, index) => <span key={index} />)}
          </div>
          <p className="links-relay" style={{ left: `${relayAt(places.map((each) => each.relayed)) * 100}%` }}>{relay}</p>
        </div>
        <div className="links-computer">
          <p>{computer.name}</p>
          <code>{told}</code>
        </div>
      </div>
      <div className="links-says">
        <p>
          {place.text} <a href={onSite(place.link.href)}>{place.link.label}</a>
        </p>
        <button type="button" onClick={toggle}>{stopped ? 'Play' : 'Pause'}</button>
      </div>
    </section>
  );
}
