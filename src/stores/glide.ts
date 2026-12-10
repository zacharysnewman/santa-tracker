import tracker from './tracker';
import state from './state';
import type { LonLat } from '../eta/geometry';
import type { Route } from '../eta/route';

/** Chainages that differ by more than this (meters) are shown as a jump instead of a glide. */
const JUMP_M = 500;
/** Pace is measured over the updates of roughly this long, so uneven batches average out. */
const PACE_WINDOW_MS = 4000;
/** Time constant for blending out the gap between where Santa was drawn and where a new update puts him. */
const CORRECT_MS = 2000;
/** Prediction runs at most this many update intervals past the newest update, so a stop overshoots only a little. */
const CAP_INTERVALS = 1.5;
/** The tracker lowers its chainage only on a confirmed reversal; smaller drops than this are rounding. */
const REVERSE_M = 1;
const DEFAULT_INTERVAL_MS = 1000;
const MIN_INTERVAL_MS = 250;
const MAX_INTERVAL_MS = 20_000;

/** Least-squares pace (m/ms) through the samples, which smooths uneven batch sizes better than first-to-last. */
const pace = (samples: { t: number; m: number }[]): number => {
  const n = samples.length;
  if (n < 2) return 0;
  const tMean = samples.reduce((a, s) => a + s.t, 0) / n;
  const mMean = samples.reduce((a, s) => a + s.m, 0) / n;
  let num = 0;
  let den = 0;
  for (const s of samples) {
    num += (s.t - tMean) * (s.m - mMean);
    den += (s.t - tMean) ** 2;
  }
  return den > 0 ? Math.max(0, num / den) : 0;
};

/**
 * Turns the tracker's stepwise sleigh chainage into a continuous one that keeps up with him. Between updates Santa
 * keeps moving at his recent pace (predicted, rather than caught up one update late), and each new update is blended
 * in over a couple of seconds so he never jumps. Prediction stops about one update interval past the newest update,
 * and small corrections never move him backwards, so a stop shows as a brief hold rather than a step back (only a
 * reversal the tracker confirmed moves him back). Working in distance along the route (not lon/lat) keeps him on the
 * road through bends. Asking for a value never mutates anything outside this object.
 */
export class Glide {
  private m0?: number;
  private t0 = 0;
  /** Pace in meters per millisecond. */
  private v = 0;
  private err = 0;
  private floor = -Infinity;
  private interval = DEFAULT_INTERVAL_MS;
  private key?: number;
  private samples: { t: number; m: number }[] = [];

  /**
   * Feeds the newest snapped chainage (or undefined when there is none). `key` identifies the update (the fix time);
   * a new key with the same chainage means Santa reported in without moving.
   */
  push(next: number | undefined, now: number, key?: number) {
    if (next === undefined) {
      this.m0 = undefined;
      this.samples = [];
      return;
    }
    if (this.m0 === next && (key === undefined || key === this.key)) return;
    this.key = key;
    const shown = this.at(now);
    if (shown === undefined || this.m0 === undefined || Math.abs(shown - next) > JUMP_M) {
      this.m0 = next;
      this.t0 = now;
      this.v = 0;
      this.err = 0;
      this.floor = -Infinity;
      this.interval = DEFAULT_INTERVAL_MS;
      this.samples = [{ t: now, m: next }];
      return;
    }
    const gap = Math.min(MAX_INTERVAL_MS, Math.max(MIN_INTERVAL_MS, now - this.t0));
    this.interval += (gap - this.interval) * 0.3;
    this.samples.push({ t: now, m: next });
    while (this.samples.length > 2 && now - this.samples[1].t >= PACE_WINDOW_MS) this.samples.shift();
    this.v = next <= this.m0 ? 0 : pace(this.samples);
    this.err = shown - next;
    this.floor = next < this.m0 - REVERSE_M ? -Infinity : shown;
    this.m0 = next;
    this.t0 = now;
  }

  /** The chainage to draw at `now` (a monotonic millisecond clock). */
  at(now: number): number | undefined {
    if (this.m0 === undefined) return undefined;
    const dt = Math.max(0, now - this.t0);
    const ahead = this.v * Math.min(dt, this.interval * CAP_INTERVALS);
    return Math.max(this.m0 + ahead + this.err * Math.exp(-dt / CORRECT_MS), this.floor);
  }
}

const glide = new Glide();
let glideRoute: Route | undefined;
let held: number | undefined;

/** Sleigh chainage (meters along the route) to draw at `now` (performance.now()); frozen while paused. */
export const smoothedChainage = (now: number): number | undefined => {
  const snap = tracker.snapshot;
  const route = tracker.route;
  if (route !== glideRoute) {
    glideRoute = route;
    glide.push(undefined, now);
  }
  const live = snap?.snapped && route ? snap.m : undefined;
  glide.push(live, now, snap?.lastFixT);
  // A clock estimate is exact at any instant, so draw it directly instead of smoothing its 5 s steps.
  const m = live === undefined ? undefined : (tracker.clockChainage?.() ?? glide.at(now));
  if (state.santaPaused) return (held ??= m);
  held = undefined;
  return m;
};

/** Where Santa will be drawn `aheadMs` from now if he keeps his current pace (bounded by the glide's prediction cap). */
export const smoothedChainageAhead = (now: number, aheadMs: number): number | undefined => {
  const m = smoothedChainage(now);
  if (m === undefined || state.santaPaused) return m;
  return tracker.clockChainage?.(aheadMs) ?? glide.at(now + aheadMs);
};

/** The tracker's sleigh position smoothed for drawing at `now` (performance.now()); frozen while Santa is paused. */
export const smoothedSleigh = (now: number): LonLat | undefined => {
  const m = smoothedChainage(now);
  const route = tracker.route;
  return m === undefined || !route ? undefined : route.lonLatAt(m);
};
