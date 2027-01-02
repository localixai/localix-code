import { useRef } from 'react';
import { useReveal } from '@/shared/lib/reveal';
import { LANDING } from '@/shared/config';
import { Closing } from '@/widgets/closing';
import { Facts } from '@/widgets/facts';
import { Footer } from '@/widgets/footer';
import { Hero } from '@/widgets/hero';
import { Links } from '@/widgets/links';
import { Loop } from '@/widgets/loop';
import { Nav } from '@/widgets/nav';
import { Places } from '@/widgets/places';
import { Related } from '@/widgets/related';
import { Releases } from '@/widgets/releases';
import { Roster } from '@/widgets/roster';
import { Pair, Stage } from '@/widgets/stage';
import { Walk } from '@/widgets/walk';
import { Wire } from '@/widgets/wire';

/** The landing: the hero, where the product runs, the cards as a stack, the docs as an index, the
 *  releases, related projects, and how to start. What is under the window's edge comes in as it is
 *  reached. */
export function LandingPage() {
  const main = useRef<HTMLElement>(null);
  useReveal(main);
  return (
    <>
      <Nav />
      <main id="main" ref={main}>
        {LANDING.hero.live ? <Stage /> : <Hero />}
        <Pair />
        <Places />
        <Links />
        <Walk />
        <Wire />
        <Facts />
        <Loop />
        <Roster />
        <Releases />
        <Related />
        <Closing />
      </main>
      <Footer />
    </>
  );
}
