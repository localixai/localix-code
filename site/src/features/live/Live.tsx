import { type RefObject, useEffect, useRef, useState } from 'react';
import { onSite, type LiveFrame } from '@/shared/config';
import './Live.css';

/**
 * A screen of the product as a page of its own (`public/live/`), drawn at the size it was made
 * for and scaled to the room it has, so its words stay sharp. Its picture stands there until it
 * comes. One with nothing to press is a picture to the finger and the reader.
 */
export function Live({ frame, page }: { frame: LiveFrame; page?: RefObject<HTMLIFrameElement | null> }) {
  const { src, label, width, height, still } = frame;
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState<number>();
  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const fit = new ResizeObserver(([entry]) => setScale((entry?.contentRect.width ?? width) / width));
    fit.observe(node);
    return () => fit.disconnect();
  }, [width]);
  // A screen is a page's weight: it is asked for once this one is there, its picture standing first.
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    const ask = () => setAsked(true);
    if (document.readyState === 'complete') return ask();
    addEventListener('load', ask, { once: true });
    return () => removeEventListener('load', ask);
  }, []);
  const picture = still ? { backgroundImage: `url(${onSite(still)})` } : {};
  return (
    <div ref={box} className="live" style={{ aspectRatio: `${width} / ${height}`, ...picture }}>
      <iframe
        ref={page}
        src={asked ? onSite(src) : undefined}
        aria-label={label}
        width={width}
        height={height}
        scrolling="no"
        tabIndex={page ? 0 : -1}
        style={{ transform: `scale(${scale ?? 1})`, opacity: scale && asked ? 1 : 0, pointerEvents: page ? 'auto' : 'none' }}
      />
    </div>
  );
}
