import { createPanoramaGeometry } from '#lib/utils/panorama-xr.ts';
import type { PanoData } from '@photo-sphere-viewer/core';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';

const full = {
  isEquirectangular: true,
  fullWidth: 4000,
  fullHeight: 2000,
  croppedX: 0,
  croppedY: 0,
  croppedWidth: 4000,
  croppedHeight: 2000,
} as Required<PanoData>;

/** Get the texture coordinates that are visible when looking in the given direction from the center. */
const look = (panoData: Required<PanoData>, heading: number, direction: [number, number, number]) => {
  const mesh = new Mesh(createPanoramaGeometry(panoData, heading), new MeshBasicMaterial({ side: DoubleSide }));
  const [hit] = new Raycaster(new Vector3(), new Vector3(...direction)).intersectObject(mesh);
  return hit?.uv;
};

describe('createPanoramaGeometry', () => {
  it.each([0.25, 0.4, 0.6])('should start at heading %s', (heading) => {
    const uv = look(full, heading, [0, 0, -1]);
    expect(uv?.x).toBeCloseTo(heading, 2);
    expect(uv?.y).toBeCloseTo(0.5, 2);
  });

  it('should not mirror the panorama', () => {
    expect(look(full, 0.5, [1, 0, 0])?.x).toBeCloseTo(0.75, 2);
    expect(look(full, 0.5, [-1, 0, 0])?.x).toBeCloseTo(0.25, 2);
    expect(look(full, 0.5, [0, 1, -1])?.y).toBeCloseTo(0.75, 2);
  });

  it('should only cover the cropped area', () => {
    const cropped = {
      ...full,
      croppedX: 1000,
      croppedWidth: 2000,
      croppedY: 750,
      croppedHeight: 500,
    } as Required<PanoData>;
    const uv = look(cropped, 0.5, [0, 0, -1]);
    expect(uv?.x).toBeCloseTo(0.5, 2);
    expect(uv?.y).toBeCloseTo(0.5, 2);
    expect(look(cropped, 0.5, [0, 0, 1])).toBeUndefined();
    expect(look(cropped, 0.5, [0, 1, -0.1])).toBeUndefined();
  });
});
