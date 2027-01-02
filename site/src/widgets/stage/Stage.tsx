import { Get } from '@/features/get';
import { LANDING, SITE, onSite } from '@/shared/config';
import { rich } from '@/shared/lib/rich';
import { SectionHead } from '@/shared/ui';
import { Desk } from './Desk';
import { Scene } from './Scene';
import './Stage.css';

/** The first screen of a product that is an app: what it promises in one large line, one sentence,
 *  the ways in, what it works with; under it the product at work, live: over the apps of a desk (`Desk`),
 *  or on both devices (`Scene`). */
export function Stage() {
  const { title, lede, live, window, desk, works } = LANDING.hero;
  if (!live || !window) return null;
  return (
    <section className="stage wrap">
      <div className="stage-copy">
        <h1>
          {title.rest.split('\n').map((line) => (
            <span key={line}>{line} </span>
          ))}
        </h1>
        <div className="stage-text">
          <p className="stage-lede">{rich(lede)}</p>
          {SITE.ways && <Get ways={SITE.ways} />}
          {works && (
            <ul className="stage-works" aria-label={works.label}>
              {works.items.map((item) => (
                <li key={item.name}>
                  <img src={onSite(item.icon)} alt={item.name} title={item.name} width={24} height={24} />
                </li>
              ))}
              <li>{works.more}</li>
            </ul>
          )}
        </div>
      </div>
      {desk ? <Desk desk={desk} /> : <Scene phone={live} window={window} />}
    </section>
  );
}

/** The work on two devices, under the first screen where that is the desk's. */
export function Pair() {
  const { hero, pair } = LANDING;
  if (!pair || !hero.live || !hero.window) return null;
  return (
    <section className="pair wrap" aria-labelledby="pair-title">
      <SectionHead id="pair-title" title={pair.title} />
      <p className="pair-lede">{pair.lede}</p>
      <Scene phone={hero.live} window={hero.window} />
    </section>
  );
}
