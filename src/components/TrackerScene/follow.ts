import Camera from '@arcgis/core/Camera';
import Point from '@arcgis/core/geometry/Point';
import { reaction } from 'mobx';
import state from '../../stores/state';
import tracker from '../../stores/tracker';
import { smoothedSleigh } from '../../stores/glide';
import { routeHeading, santaModelRequested } from '../TrackerMap/layers';
import { createGroundTracker } from './ground';
import type { Route } from '../../eta/route';

/** Looks ahead along the route from behind and above, rather than straight down. */
export const CHASE_TILT = 65;
/** Camera distance while following; close enough to see the houses Santa drives past. Zooming cancels follow. */
export const FOLLOW_SCALE = 1200;
/** Closer chase for the 15 ft animated Santa, so he reads as a person rather than a speck. */
export const FOLLOW_SCALE_SANTA = 250;
/** Time for the camera to fly from wherever it is to the chase position when follow is switched on. */
const FLY_IN_MS = 1500;
/** Time constant of the heading smoothing; larger turns the camera more lazily at bends. */
const HEADING_TAU_MS = 1500;
/** The camera looks this far (meters) each side of the sleigh to pick its heading, so it ignores small wiggles. */
const CAMERA_HEADING_SPAN_M = 60;
/** Time constant of the height smoothing, so the camera rides over hills instead of jolting at each elevation sample. */
const GROUND_TAU_MS = 1000;
const M_PER_DEG = 111320;

/** The heading equivalent to `target` that is nearest `current`, so the camera never spins the long way past north. */
export const unwrapHeading = (current: number, target: number) =>
  current + ((((target - current) % 360) + 540) % 360) - 180;

/** Moves `current` toward `target` by an exponential step for `dtMs`, taking the short way round. */
export const easeHeading = (current: number, target: number, dtMs: number) =>
  current + (unwrapHeading(current, target) - current) * (1 - Math.exp(-dtMs / HEADING_TAU_MS));

/** Moves `current` toward `target` by an exponential step for `dtMs`. */
export const easeGround = (current: number, target: number, dtMs: number) =>
  current + (target - current) * (1 - Math.exp(-dtMs / GROUND_TAU_MS));

/**
 * Keeps the 3D camera on the sleigh, facing its direction of travel, while `state.followSanta` is on. Switching it on
 * flies the camera in once; after that the camera pose is set every frame from the smoothed sleigh position, so it
 * glides instead of restarting an animation at each tracker update. The camera holds its height above the ground under
 * the sleigh, not a fixed altitude, so climbing or descending a hill neither drops it toward the ground nor lets the
 * sleigh drift up or down the screen. Any viewer gesture turns follow off. Returns a disposer.
 */
export const startFollow = (view: __esri.SceneView, getRoute: () => Route): (() => void) => {
  let frame = 0;
  let run = 0;
  let groundUnder = createGroundTracker(view);

  const stopLoop = () => {
    run++;
    cancelAnimationFrame(frame);
  };

  const chase = (token: number) => {
    const first = smoothedSleigh(performance.now());
    if (!first) return;
    // Hold whatever distance the fly-in settled at, as a ground offset behind the sleigh plus a height above the
    // ground under him. Until the first elevation answer arrives the altitude stays where the fly-in left it.
    const cam = view.camera;
    const cosLat = Math.cos((first.lat * Math.PI) / 180);
    const back = Math.hypot(
      (cam.position.latitude! - first.lat) * M_PER_DEG,
      (cam.position.longitude! - first.lon) * M_PER_DEG * cosLat
    );
    let z = cam.position.z!;
    let height: number | undefined;
    let ground: number | undefined;
    let heading = cam.heading;
    let last = performance.now();
    const step = (now: number) => {
      if (token !== run || !state.followSanta) return;
      const pos = smoothedSleigh(now);
      const snap = tracker.snapshot;
      if (pos && snap) {
        const dt = now - last;
        heading = easeHeading(heading, routeHeading(getRoute(), snap.mHigh, CAMERA_HEADING_SPAN_M), dt);
        const sampled = groundUnder.at(pos.lon, pos.lat, now);
        if (sampled !== undefined) {
          if (ground === undefined || height === undefined) {
            ground = sampled;
            height = z - sampled;
          } else ground = easeGround(ground, sampled, dt);
          z = ground + height;
        }
        const rad = (heading * Math.PI) / 180;
        view.camera = new Camera({
          position: new Point({
            longitude: pos.lon - (back * Math.sin(rad)) / (M_PER_DEG * cosLat),
            latitude: pos.lat - (back * Math.cos(rad)) / M_PER_DEG,
            z
          }),
          heading,
          tilt: CHASE_TILT
        });
      }
      last = now;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };

  const begin = () => {
    stopLoop();
    const token = run;
    const snap = tracker.snapshot;
    const pos = smoothedSleigh(performance.now());
    if (!state.followSanta || !view.ready || !snap?.snapped || !pos) return;
    // A fresh tracker, so a stale answer from an earlier session can't set the height; asked now so its first answer is
    // usually in by the time the fly-in ends.
    groundUnder = createGroundTracker(view);
    groundUnder.at(pos.lon, pos.lat, performance.now());
    view
      .goTo(
        {
          target: new Point({ longitude: pos.lon, latitude: pos.lat }),
          heading: unwrapHeading(view.camera.heading, routeHeading(getRoute(), snap.mHigh)),
          tilt: CHASE_TILT,
          scale: santaModelRequested() ? FOLLOW_SCALE_SANTA : FOLLOW_SCALE
        },
        { duration: FLY_IN_MS }
      )
      .then(() => token === run && state.followSanta && chase(token))
      .catch(() => {
        /* superseded by the viewer; nothing to do */
      });
  };

  const stopFollow = () => {
    if (state.followSanta) state.setFollowSanta(false);
  };

  // Start (or restart after the first fix arrives) whenever follow is switched on; stop when it is off.
  const dispose = reaction(
    () => [state.followSanta, Boolean(tracker.snapshot?.snapped)],
    ([on]) => (on ? begin() : stopLoop()),
    { fireImmediately: true }
  );
  const gestures = (['drag', 'mouse-wheel', 'key-down'] as const).map((type) => view.on(type, stopFollow));
  const interacting = view.watch('interacting', (now: boolean) => now && stopFollow());
  return () => {
    stopLoop();
    dispose();
    gestures.forEach((g) => g.remove());
    interacting.remove();
  };
};
