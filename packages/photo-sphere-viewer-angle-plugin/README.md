# Angle plugin for Photo Sphere Viewer

Shows panoramas that don't say how much of the sphere they cover. It works out the angle from what is known about the
camera, and adds a slider to correct it. Images with panorama metadata are left alone.

```ts
import { Viewer } from '@photo-sphere-viewer/core';
import { AnglePlugin } from 'photo-sphere-viewer-angle-plugin';

new Viewer({
  container,
  panorama: 'panorama.jpg',
  plugins: [AnglePlugin.withConfig({ metadataUrl: 'panorama.jpg' })],
  navbar: ['angle', 'zoom', 'fullscreen'],
});
```

`metadataUrl` is the original file with its Exif data. Only the first 256 KB are downloaded.

## How the angle is found

The first rule that applies is used:

1. **Full sphere:** the image is exactly 2:1, its left and right edge join up, and its top and bottom have little detail.
2. **Known camera:** the entry in [`src/cameras.ts`](src/cameras.ts), which is a fixed scale or uses what the camera records.
3. **Lens:** the angle of the lens for the way the camera was held, less 15% for stitching and trimming.
4. **Default:** 62° from top to bottom, which is typical for a phone held upright.

An image is never wider than 360° or higher than 180°. Double-click the slider to go back to the estimate.

## Adding a camera

Take a sweep panorama and a few ordinary photos of the same scene without zoom, and run:

```sh
python tools/calibrate.py panorama.jpg photo1.jpg photo2.jpg
```

Repeat it for a few panoramas, because single measurements can be off by 20% or more. If the degrees per pixel agree, add an
entry with `type: 'scale'` to `src/cameras.ts`, and an example to `test/plugin.test.ts`. A sweep of more than a full turn is
the best check: the distance between the two copies of the same object is exactly 360°.
