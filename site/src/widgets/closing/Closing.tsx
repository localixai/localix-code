import { Get } from '@/features/get';
import { LANDING, SITE, onSite } from '@/shared/config';
import { rich } from '@/shared/lib/rich';
import { Action, SectionHead } from '@/shared/ui';
import './Closing.css';

/** The page's end: how to start, in numbered steps, then where to go. The first link is the
 *  filled action; where the site has `ways`, they are, before the links. The
 *  bar's action lands here (`#start`). */
export function Closing() {
  const { title, aside, steps, links } = LANDING.closing;
  return (
    <section id="start" className="closing wrap" aria-labelledby="closing-title">
      <SectionHead id="closing-title" title={title} aside={aside && <p className="label">{aside}</p>} />
      <ol className="closing-steps">
        {steps.map((step, at) => (
          <li key={step.title} className="reveal">
            <span className="label" aria-hidden="true">
              {String(at + 1).padStart(2, '0')}
            </span>
            <h3>{step.title}</h3>
            <p>{rich(step.text)}</p>
          </li>
        ))}
      </ol>
      {SITE.ways && <Get ways={SITE.ways} />}
      {links.length > 0 && (
        <p className="closing-links">
          {links.map((link, at) => (
            <Action key={link.href} href={onSite(link.href)} filled={!SITE.ways && at === 0}>
              {link.label}
            </Action>
          ))}
        </p>
      )}
    </section>
  );
}
