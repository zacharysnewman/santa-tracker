import Camera from '@arcgis/core/Camera';
import Point from '@arcgis/core/geometry/Point';
import { reaction } from 'mobx';
import state from '../../stores/state';
import tracker from '../../stores/tracker';
import { smoothedChainage, smoothedChainageAhead, smoothedSleigh } from '../../stores/glide';
import { routeHeading, santaModelRequested } from '../TrackerMap/layers';
import type { Route } from '../../eta/route';
import type { LonLat } from '../../eta/geometry';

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
const M_PER_DEG = 111320;

/** The heading equivalent to `target` that is nearest `current`, so the camera never spins the long way past north. */
export const unwrapHeading = (current: number, target: number) =>
  current + ((((target - current) % 360) + 540) % 360) - 180;

/** Ground distance in meters between two lon/lat points, on a local flat approximation (fine over a few km). */
export const groundDistance = (a: { longitude?: number | null; latitude?: number | null }, b: LonLat) => {
  const cosLat = Math.cos((b.lat * Math.PI) / 180);
  return Math.hypot(((a.latitude ?? b.lat) - b.lat) * M_PER_DEG, ((a.longitude ?? b.lon) - b.lon) * M_PER_DEG * cosLat);
};

/** Moves `current` toward `target` by an exponential step for `dtMs`, taking the short way round. */
export const easeHeading = (current: number, target: number, dtMs: number) =>
  current + (unwrapHeading(current, target) - current) * (1 - Math.exp(-dtMs / HEADING_TAU_MS));

/**
 * Keeps the 3D camera on the sleigh, facing its direction of travel, while `state.followSanta` is on. Switching it on
 * flies the camera in once; after that the camera pose is set every frame from the smoothed sleigh position, so it
 * glides instead of restarting an animation at each tracker update. Any viewer gesture turns follow off. Returns a
 * disposer.
 */
export const startFollow = (view: __esri.SceneView, getRoute: () => Route): (() => void) => {
  let frame = 0;
  let run = 0;

  const stopLoop = () => {
    run++;
    cancelAnimationFrame(frame);
  };

  const chase = (token: number, aim: LonLat) => {
    // Hold whatever distance the fly-in settled at, as a ground offset behind the sleigh plus a height. It is measured
    // to the point the camera was flown to look at, not to where Santa is now: he keeps moving during the fly-in, and
    // measuring to him would leave the camera aimed that far behind him for the rest of the chase.
    const cam = view.camera;
    const back = groundDistance(cam.position, aim);
    const cosLat = Math.cos((aim.lat * Math.PI) / 180);
    const z = cam.position.z!;
    let heading = cam.heading;
    let last = performance.now();
    const step = (now: number) => {
      if (token !== run || !state.followSanta) return;
      // Heading comes from where Santa is drawn, every frame, so the easing chases a smoothly moving target instead
      // of one that jumps at each tracker update (which made turns pulse fast-slow once a second).
      const m = smoothedChainage(now);
      const pos = smoothedSleigh(now);
      if (pos && m !== undefined) {
        heading = easeHeading(heading, routeHeading(getRoute(), m, CAMERA_HEADING_SPAN_M), now - last);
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
    // Fly to where Santa will be when the fly-in lands, so the chase picks him up there without a jump.
    const aimM = smoothedChainageAhead(performance.now(), FLY_IN_MS);
    if (!state.followSanta || !view.ready || !snap?.snapped || aimM === undefined) return;
    const aim = getRoute().lonLatAt(aimM);
    view
      .goTo(
        {
          target: new Point({ longitude: aim.lon, latitude: aim.lat }),
          heading: unwrapHeading(view.camera.heading, routeHeading(getRoute(), aimM)),
          tilt: CHASE_TILT,
          scale: santaModelRequested() ? FOLLOW_SCALE_SANTA : FOLLOW_SCALE
        },
        { duration: FLY_IN_MS }
      )
      .then(() => token === run && state.followSanta && chase(token, aim))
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
    // Compare by value: the array is new on every tracker update, and comparing it by identity restarted the fly-in
    // about once a second, so the camera eased in and out toward Santa and the per-frame chase never took over.
    { fireImmediately: true, equals: (a, b) => a[0] === b[0] && a[1] === b[1] }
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
