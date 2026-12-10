import { describe, it, expect, vi } from 'vitest';

const snapshot: { snapped: { lon: number; lat: number }; m: number } = { snapped: { lon: 0, lat: 0 }, m: 0 };
// An L-shaped route: 100 m east, then 100 m north, so a straight lon/lat glide would cut the corner.
const route = {
  lonLatAt: (m: number) => (m <= 100 ? { lon: m, lat: 0 } : { lon: 100, lat: m - 100 })
};
vi.mock('../../../src/stores/tracker', () => ({
  default: {
    get snapshot() {
      return snapshot;
    },
    get route() {
      return route;
    }
  }
}));

import { Glide, smoothedChainageAhead, smoothedSleigh } from '../../../src/stores/glide';
import state from '../../../src/stores/state';

describe('smoothedSleigh', () => {
  it('holds still while Santa is paused and resumes afterwards', () => {
    snapshot.m = 0;
    state.setSantaPaused(true);
    const held = smoothedSleigh(0);
    snapshot.m = 20;
    expect(smoothedSleigh(1000)).toEqual(held);
    expect(smoothedSleigh(5000)).toEqual(held);
    state.setSantaPaused(false);
    // Released, he carries on from the newest position; with no further updates he coasts at most ~1.5 updates on.
    const lon = smoothedSleigh(9000)!.lon;
    expect(lon).toBeGreaterThanOrEqual(20);
    expect(lon).toBeLessThanOrEqual(50);
  });

  it('follows the route through a bend instead of cutting the corner', () => {
    state.setSantaPaused(false);
    // Far-apart chainages jump, which clears whatever the earlier test left behind.
    snapshot.m = 2000;
    smoothedSleigh(20_000);
    snapshot.m = 80;
    smoothedSleigh(30_000);
    snapshot.m = 120;
    smoothedSleigh(31_000);
    // Every drawn point is on one of the two legs, never on the chord between them.
    for (const t of [31_200, 31_500, 31_800, 32_000]) {
      const p = smoothedSleigh(t)!;
      expect(p.lon === 100 || p.lat === 0).toBe(true);
    }
  });
});

describe('smoothedChainageAhead', () => {
  it('looks ahead along his current pace, for aiming the follow fly-in', () => {
    state.setSantaPaused(false);
    snapshot.m = 5000;
    smoothedSleigh(100_000);
    for (let i = 1; i <= 5; i++) {
      snapshot.m = 5000 + i * 60;
      smoothedSleigh(100_000 + i * 1000);
    }
    const now = 105_000;
    const ahead = smoothedChainageAhead(now, 1000)!;
    expect(ahead).toBeGreaterThan(smoothedChainageAhead(now, 0)! + 40);
  });
});

/** Feeds `steps` (meters per update) one update per `everyMs`, sampling the drawn chainage every 50 ms. */
const run = (g: Glide, steps: number[], everyMs = 1000) => {
  const drawn: { t: number; m: number }[] = [];
  let m = 0;
  g.push(0, 0, 0);
  for (let i = 0; i < steps.length; i++) {
    for (let t = i * everyMs; t < (i + 1) * everyMs; t += 50) drawn.push({ t, m: g.at(t)! });
    m += steps[i];
    g.push(m, (i + 1) * everyMs, i + 1);
  }
  return { drawn, last: m };
};

describe('Glide', () => {
  it('shows the first chainage immediately', () => {
    const g = new Glide();
    g.push(50, 0);
    expect(g.at(0)).toBe(50);
  });

  it('keeps up with a steady sleigh instead of trailing one update behind', () => {
    const g = new Glide();
    const { last } = run(g, Array(10).fill(60));
    // Half an update after the newest fix he is already past it, at his true position, not 60 m back.
    expect(g.at(10_500)).toBeGreaterThan(last + 25);
    expect(g.at(10_500)).toBeLessThan(last + 35);
  });

  it('moves at an even pace once settled, with no fast-slow pulse per update', () => {
    const g = new Glide();
    const { drawn } = run(g, Array(12).fill(60));
    const speeds = drawn
      .filter((d) => d.t >= 6000)
      .slice(1)
      .map((d, i, a) => (i === 0 ? undefined : (d.m - a[i - 1].m) / 50))
      .filter((v): v is number => v !== undefined);
    for (const v of speeds) expect(v).toBeCloseTo(0.06, 2);
  });

  it('evens out batches that alternate between short and long hops', () => {
    const g = new Glide();
    const { drawn } = run(
      g,
      Array(16)
        .fill(0)
        .map((_, i) => (i % 2 ? 90 : 60))
    );
    const late = drawn.filter((d) => d.t >= 8000);
    const speeds = late.slice(1).map((d, i) => (d.m - late[i].m) / 50);
    // The real pace is 75 m/s; the old glide swung between 60 and 90 every second.
    for (const v of speeds) {
      expect(v).toBeGreaterThan(0.06);
      expect(v).toBeLessThan(0.09);
    }
  });

  it('never moves backwards when Santa stops, and only overshoots a little', () => {
    const g = new Glide();
    const { drawn, last } = run(g, [...Array(6).fill(60), 0, 0, 0, 0]);
    for (let i = 1; i < drawn.length; i++) expect(drawn[i].m).toBeGreaterThanOrEqual(drawn[i - 1].m - 1e-9);
    expect(g.at(20_000)).toBeLessThan(last + 100);
  });

  it('holds still on updates that report no movement', () => {
    const g = new Glide();
    run(g, Array(5).fill(60));
    const before = g.at(5000)!;
    g.push(300, 6000, 99);
    expect(g.at(20_000)).toBeCloseTo(Math.max(before, g.at(6000)!));
  });

  it('jumps instead of gliding across large gaps', () => {
    const g = new Glide();
    g.push(0, 0);
    g.push(2000, 1000);
    expect(g.at(1000)).toBe(2000);
  });

  it('clears when there is no position', () => {
    const g = new Glide();
    g.push(0, 0);
    g.push(undefined, 10);
    expect(g.at(20)).toBeUndefined();
  });
});
