import { describe, it, expect, vi } from 'vitest';

vi.mock('@arcgis/core/Camera', () => ({ default: class Camera {} }));
vi.mock('../../../src/stores/glide', () => ({ smoothedSleigh: vi.fn() }));
vi.mock('@arcgis/core/geometry/Point', () => ({ default: class Point {} }));
vi.mock('@arcgis/core/geometry/SpatialReference', () => ({ default: { WGS84: {} } }));
vi.mock('../../../src/components/TrackerMap/layers', () => ({ routeHeading: vi.fn() }));

import { easeGround, easeHeading, unwrapHeading } from '../../../src/components/TrackerScene/follow';

describe('unwrapHeading', () => {
  it('returns the target when it is already nearby', () => {
    expect(unwrapHeading(90, 100)).toBe(100);
    expect(unwrapHeading(100, 90)).toBe(90);
  });

  it('turns the short way across north instead of spinning around', () => {
    expect(unwrapHeading(350, 10)).toBe(370);
    expect(unwrapHeading(10, 350)).toBe(-10);
  });

  it('stays continuous after several wraps', () => {
    expect(unwrapHeading(725, 10)).toBe(730);
  });
});

describe('easeHeading', () => {
  it('moves part of the way the short way round', () => {
    const next = easeHeading(350, 10, 500);
    expect(next).toBeGreaterThan(350);
    expect(next).toBeLessThan(370);
  });

  it('does not move without elapsed time', () => {
    expect(easeHeading(40, 90, 0)).toBe(40);
  });
});

describe('easeGround', () => {
  it('moves part of the way toward the new ground and settles there', () => {
    const next = easeGround(100, 120, 500);
    expect(next).toBeGreaterThan(100);
    expect(next).toBeLessThan(120);
    expect(easeGround(100, 120, 60_000)).toBeCloseTo(120);
  });

  it('holds still when no time has passed', () => {
    expect(easeGround(100, 120, 0)).toBe(100);
  });
});
