import { LANDING } from '@/shared/config';
import './Facts.css';

/** Three facts anyone can check, each as large as a headline over its one line. */
export function Facts() {
  const { facts } = LANDING;
  if (!facts) return null;
  return (
    <section className="facts" aria-label="In short">
      <dl className="wrap">
        {facts.map((fact) => (
          <div key={fact.value}>
            <dt>{fact.text}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
