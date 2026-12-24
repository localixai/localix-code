import { LANDING, onSite } from '@/shared/config';
import './Wire.css';

/** What passes between two ends and what the middle can see of it: the ends named, the middle
 *  drawn as it is there. */
export function Wire() {
  const { wire } = LANDING;
  if (!wire) return null;
  const { title, text, ends, between, link } = wire;
  return (
    <section className="wire" aria-labelledby="wire-title">
      <div className="wrap">
        <header className="wire-head">
          <h2 id="wire-title" className="big">{title}</h2>
          <p>
            {text} <a href={onSite(link.href)}>{link.label}</a>
          </p>
        </header>
        <div className="wire-way reveal">
          <p className="wire-end">{ends[0]}</p>
          <div className="wire-between">
            <p>{between.name}</p>
            <code aria-hidden="true">{between.sees}</code>
          </div>
          <p className="wire-end">{ends[1]}</p>
        </div>
      </div>
    </section>
  );
}
