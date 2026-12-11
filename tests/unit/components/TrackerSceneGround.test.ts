import { describe, it, expect, vi } from 'vitest';

vi.mock('@arcgis/core/geometry/Point', () => ({ default: class Point {} }));
vi.mock('@arcgis/core/geometry/SpatialReference', () => ({ default: { WGS84: {} } }));

import { createGroundTracker } from '../../../src/components/TrackerScene/ground';

const viewWith = (layers: number, queryElevation = vi.fn()) =>
  ({ map: { ground: { layers: { length: layers }, queryElevation } } }) as unknown as __esri.SceneView;

describe('createGroundTracker', () => {
  it('puts flat ground at 0 without querying, since flat ground has no elevation layer to ask', () => {
    const queryElevation = vi.fn(() => Promise.reject(new Error('elevation-query:invalid-layer')));
    const ground = createGroundTracker(viewWith(0, queryElevation));
    expect(ground.at(-122.5, 47.2, 0)).toBe(0);
    expect(queryElevation).not.toHaveBeenCalled();
  });

  it('uses the elevation service when the ground has terrain, keeping the last good answer', async () => {
    const queryElevation = vi
      .fn()
      .mockResolvedValueOnce({ geometry: { z: 87 } })
      .mockResolvedValueOnce({ geometry: { z: 3e37 } });
    const ground = createGroundTracker(viewWith(1, queryElevation));
    expect(ground.at(-122.5, 47.2, 0)).toBeUndefined();
    await vi.waitFor(() => expect(ground.at(-122.5, 47.2, 100)).toBe(87));
    ground.at(-122.5, 47.2, 1000);
    await Promise.resolve();
    expect(ground.at(-122.5, 47.2, 1100)).toBe(87);
  });
});
