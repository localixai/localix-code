import { useEffect, useRef, useState } from 'react';
import { Live, useMoment } from '@/features/live';
import type { LiveFrame } from '@/shared/config';

/** The task's moments, which both devices show at once: they are one chat. */
const TASK = new Set(['work', 'ask', 'run', 'done', 'refused']);
/** How long the work is watched on the computer before the agent asks. */
const WORK_MS = 2600;

/**
 * One task on two devices. It starts in the window on the computer; the agent needs a yes, the
 * window makes room and the phone comes in with the same question. Pressed on either, both go on
 * together, as one chat does. It starts once it is in sight, and never moves by itself again.
 */
export function Scene({ phone, window: desk }: { phone: LiveFrame; window: LiveFrame }) {
  const at = useRef<HTMLDivElement>(null);
  const [both, setBoth] = useState(false);
  const [last, setLast] = useState<'desk' | 'phone'>('desk');
  const [seen, setSeen] = useState(false);
  const [desktop, mobile] = [useMoment(), useMoment()];
  useEffect(() => {
    const node = at.current;
    if (!node || seen) return;
    const watch = new IntersectionObserver(([entry]) => entry?.isIntersecting && setSeen(true), { threshold: 0.25 });
    watch.observe(node);
    return () => watch.disconnect();
  }, [seen]);
  // While it is on the screen it asks for presses: what stands over a phone's foot waits (Stage.css).
  useEffect(() => {
    const node = at.current;
    if (!node) return;
    const page = document.documentElement;
    const watch = new IntersectionObserver(([entry]) => page.toggleAttribute('data-scene', entry?.isIntersecting ?? false), { threshold: 0.15 });
    watch.observe(node);
    return () => {
      watch.disconnect();
      page.removeAttribute('data-scene');
    };
  }, []);
  const ready = seen && desktop.moment !== null && mobile.moment !== null;
  useEffect(() => {
    if (!ready || both) return;
    const timer = setTimeout(() => {
      desktop.say({ follow: 'ask' });
      mobile.say({ follow: 'ask' });
      setLast('phone');
      setBoth(true);
    }, WORK_MS);
    return () => clearTimeout(timer);
  }, [ready, both]);
  // What one device came to, the other shows.
  useEffect(() => {
    if (desktop.moment === null) return;
    setLast('desk');
    if (both && TASK.has(desktop.moment)) mobile.say({ follow: desktop.moment });
  }, [desktop.moment, desktop.strays]);
  useEffect(() => {
    if (mobile.moment === null || !both) return;
    setLast('phone');
    if (TASK.has(mobile.moment)) desktop.say({ follow: mobile.moment });
  }, [mobile.moment, mobile.strays]);
  const { moment, strays } = last === 'phone' ? mobile : desktop;
  const says = (last === 'phone' ? phone : desk).says;
  const again = () => {
    setBoth(false);
    setLast('desk');
    desktop.say({ show: 'work' });
    mobile.say({ show: 'work' });
  };
  return (
    <div ref={at} className="scene" data-both={both || undefined}>
      <p className="stage-says" aria-live="polite">
        {strays > 0 ? says?.stray : says?.moments[moment ?? 'work']}{' '}
        {both && moment !== 'ask' && (
          <button type="button" onClick={again}>
            {says?.again}
          </button>
        )}
      </p>
      <div className="scene-devices">
        <div className="scene-desk">
          <Live frame={desk} page={desktop.page} />
        </div>
        <div className="scene-phone" inert={!both}>
          <div className="stage-screen">
            <Live frame={phone} page={mobile.page} />
          </div>
        </div>
      </div>
    </div>
  );
}
