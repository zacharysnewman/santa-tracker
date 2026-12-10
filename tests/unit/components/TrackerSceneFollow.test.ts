import { describe, it, expect, vi } from 'vitest';

vi.mock('@arcgis/core/Camera', () => ({ default: class Camera {} }));
vi.mock('../../../src/stores/glide', () => ({
  smoothedSleigh: vi.fn(),
  smoothedChainage: vi.fn(),
  smoothedChainageAhead: vi.fn()
}));
vi.mock('@arcgis/core/geometry/Point', () => ({ default: class Point {} }));
vi.mock('../../../src/components/TrackerMap/layers', () => ({ routeHeading: vi.fn() }));

import { easeHeading, groundDistance, unwrapHeading } from '../../../src/components/TrackerScene/follow';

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

describe('groundDistance', () => {
  it('measures the chase offset to the aimed point in meters', () => {
    // 0.001 degrees of latitude is about 111 m anywhere.
    expect(groundDistance({ latitude: 47.231, longitude: -122.51 }, { lat: 47.232, lon: -122.51 })).toBeCloseTo(
      111.3,
      0
    );
  });

  it('shrinks east-west distances by the cosine of the latitude', () => {
    const d = groundDistance({ latitude: 60, longitude: 0 }, { lat: 60, lon: 0.001 });
    expect(d).toBeCloseTo(55.7, 0);
  });
});
