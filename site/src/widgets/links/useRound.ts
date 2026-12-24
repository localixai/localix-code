import { type RefObject, useEffect, useRef, useState } from 'react';
import { lastsMs, lettersOf, type Train } from './way';

/** What one place says, and what the computer answers to every place. */
export interface Exchange {
  sends: string;
  answer: string;
  relayed: boolean;
}

/** How long the computer works on it, and how long the answer is looked at. */
const WORKS_MS = 900;
const REST_MS = 1500;
/** The most letters on all the lines at once. */
export const LETTERS = 110;

export type Phase = 'sends' | 'works' | 'answers' | 'rests';
const NEXT: Record<Phase, Phase> = { sends: 'works', works: 'answers', answers: 'rests', rests: 'sends' };

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The round: a place says something, the computer works on it and tells every place, then the next
 * place speaks. It runs while it is in sight and nobody stopped it; the letters are written straight
 * into the page (`field`), a frame at a time, and only while some are on their way.
 */
export function useRound(all: Exchange[], root: RefObject<HTMLElement | null>, field: RefObject<HTMLElement | null>) {
  const [{ at, phase }, setNow] = useState<{ at: number; phase: Phase }>({ at: 0, phase: 'rests' });
  const [seen, setSeen] = useState(false);
  const [stopped, setStopped] = useState(false);
  const trains = useRef<Train[]>([]);
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const watch = new IntersectionObserver(([entry]) => setSeen(entry?.isIntersecting ?? false), { threshold: 0.3 });
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  const one = all[at];
  useEffect(() => {
    if (!seen || !one || (stopped && phase === 'rests')) return;
    const start = performance.now();
    if (phase === 'sends') trains.current = [{ line: at, words: one.sends, home: true, start }];
    if (phase === 'answers') trains.current = all.map((_, line) => ({ line, words: one.answer, home: false, start }));
    const height = field.current?.clientHeight ?? 0;
    const lasts = { sends: lastsMs(one.sends, height), works: WORKS_MS, answers: lastsMs(one.answer, height), rests: REST_MS }[phase];
    const timer = setTimeout(
      () => setNow({ at: phase === 'rests' ? (at + 1) % all.length : at, phase: NEXT[phase] }),
      still() && phase !== 'rests' ? 0 : lasts,
    );
    return () => clearTimeout(timer);
  }, [seen, stopped, at, phase]);
  useEffect(() => {
    const node = field.current;
    if (!node || still() || (phase !== 'sends' && phase !== 'answers')) return;
    const spans = [...node.children] as HTMLElement[];
    let frame = 0;
    const draw = (now: number) => {
      const box = { width: node.clientWidth, height: node.clientHeight };
      const letters = trains.current.flatMap((train) => lettersOf(train, all.length, all[train.line]?.relayed ?? false, box, now));
      spans.forEach((span, index) => {
        const letter = letters[index];
        span.style.opacity = String(letter?.seen ?? 0);
        if (!letter) return;
        if (span.textContent !== letter.shows) span.textContent = letter.shows;
        span.toggleAttribute('data-sealed', letter.sealed);
        span.style.transform = `translate(${letter.x}px, ${letter.y}px) translate(-50%, -50%)`;
      });
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      for (const span of spans) span.style.removeProperty('opacity');
    };
  }, [phase, at]);
  return {
    at,
    phase,
    stopped,
    /** The person asks for a place: it speaks now, and the round waits after it. */
    choose: (next: number) => {
      setStopped(true);
      setNow({ at: next, phase: 'sends' });
    },
    toggle: () => setStopped((was) => !was),
  };
}
