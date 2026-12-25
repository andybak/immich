import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cameras } from '../src/cameras.ts';
import { estimateAngle, isPanoramaShape, toPanoData } from '../src/estimate.ts';
import type { PanoramaMetadata } from '../src/metadata.ts';
import { parseMetadata } from '../src/metadata.ts';
import { isSphere } from '../src/sphere.ts';

/** Metadata of real panoramas, with the angle that is expected for them. */
const examples: {
  name: string;
  metadata: PanoramaMetadata;
  angle: number;
  source: string;
}[] = [
  {
    name: 'TZ60, where the recorded angle is too small',
    metadata: {
      model: 'DMC-TZ60',
      width: 1136,
      height: 3704,
      orientation: 6,
      recordedAngle: 160,
    },
    angle: 204,
    source: 'camera',
  },
  {
    name: 'TZ60, more than a full turn',
    metadata: {
      model: 'DMC-TZ60',
      width: 7504,
      height: 856,
      orientation: 1,
      recordedAngle: 180,
    },
    angle: 360,
    source: 'camera',
  },
  {
    name: 'GX80',
    metadata: {
      model: 'DMC-GX80',
      width: 2560,
      height: 6160,
      orientation: 6,
      recordedAngle: 140,
    },
    angle: 140,
    source: 'camera',
  },
  {
    name: 'HX7V',
    metadata: {
      model: 'DSC-HX7V',
      width: 4912,
      height: 1080,
      orientation: 1,
      frames: {
        width: 1920,
        height: 1080,
        sourceWidth: 4276,
        sourceHeight: 940,
      },
    },
    angle: 164,
    source: 'camera',
  },
  {
    name: 'Nothing Phone, longest sweep',
    metadata: {
      model: 'Nothing Phone (3a)',
      width: 10_144,
      height: 2048,
      orientation: 1,
    },
    angle: 330,
    source: 'camera',
  },
  {
    name: 'camera held upright with a known lens',
    metadata: {
      make: 'Panasonic',
      width: 2000,
      height: 6000,
      orientation: 6,
      focalLength35mm: 28,
    },
    angle: 162,
    source: 'lens',
  },
  {
    name: 'camera held level with a known lens',
    metadata: {
      make: 'Panasonic',
      width: 6000,
      height: 2000,
      orientation: 1,
      focalLength35mm: 28,
    },
    angle: 127,
    source: 'lens',
  },
  {
    name: 'unknown phone',
    metadata: { width: 6000, height: 2000 },
    angle: 186,
    source: 'default',
  },
];

for (const { name, metadata, angle, source } of examples) {
  test(`estimates the angle: ${name}`, () => {
    const { width, height, orientation } =
      metadata as Required<PanoramaMetadata>;
    const size =
      orientation >= 5 ? { width: height, height: width } : { width, height };
    const estimate = estimateAngle(size, metadata);
    assert.ok(Math.abs(estimate.angle - angle) < 1, `${estimate.angle}`);
    assert.equal(estimate.source, source);
  });
}

test('uses the scale of the original file for a smaller preview', () => {
  const metadata = {
    model: 'GT-I9000',
    width: 544,
    height: 2064,
    orientation: 6,
  };
  assert.deepEqual(
    estimateAngle({ width: 1032, height: 272 }, metadata),
    estimateAngle({ width: 2064, height: 544 }, metadata),
  );
});

test('never covers more than half a turn from top to bottom', () => {
  assert.equal(estimateAngle({ width: 1000, height: 9000 }).angle, 180);
});

test('has a unique entry for every camera', () => {
  const models = cameras.flatMap(({ models }) => models);
  assert.equal(new Set(models).size, models.length);
});

test('recognizes the shape of a panorama', () => {
  assert.equal(isPanoramaShape({ width: 6000, height: 2000 }), true);
  assert.equal(isPanoramaShape({ width: 2000, height: 6000 }), true);
  assert.equal(isPanoramaShape({ width: 4096, height: 2048 }), true);
  assert.equal(isPanoramaShape({ width: 4000, height: 3000 }), false);
  assert.equal(isPanoramaShape({ width: 4000, height: 1800 }), false);
  assert.equal(isPanoramaShape({ width: 0, height: 0 }), false);
  // Wider than the ordinary photos of this camera
  assert.equal(
    isPanoramaShape({ width: 1136, height: 2160 }, 'DMC-TZ60'),
    true,
  );
  assert.equal(
    isPanoramaShape({ width: 4896, height: 2752 }, 'DMC-TZ60'),
    false,
  );
});

test('centers the image on the sphere', () => {
  assert.deepEqual(toPanoData({ width: 2000, height: 500 }, 180), {
    fullWidth: 4000,
    fullHeight: 2000,
    croppedWidth: 2000,
    croppedHeight: 500,
    croppedX: 1000,
    croppedY: 750,
  });
  const tall = toPanoData({ width: 500, height: 2000 }, 90);
  assert.equal(tall.fullHeight, 4000);
  const full = toPanoData({ width: 6184, height: 1137 }, 360);
  assert.equal(full.fullWidth, 6184);
  assert.equal(full.croppedX, 0);
});

const createImage = (color: (x: number, y: number) => number) => {
  const [width, height] = [400, 200];
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      data.fill(color(x, y), (y * width + x) * 4, (y * width + x) * 4 + 4);
    }
  }
  return { data, width, height };
};

test('recognizes a full sphere by its edges, top and bottom', () => {
  const wave = (x: number, turns: number) =>
    Math.sin((x / 400) * 2 * Math.PI * turns) * 100;
  const pole = (y: number) => Math.sin((y / 200) * Math.PI);
  assert.equal(
    isSphere(createImage((x, y) => 128 + wave(x + 60, 1) * pole(y))),
    true,
  );
  assert.equal(
    isSphere(createImage((x, y) => 128 + wave(x + 100, 0.5) * pole(y))),
    false,
  );
  assert.equal(isSphere(createImage((x) => 128 + wave(x + 60, 1))), false);
});

/** Smallest JPEG header with the given Exif entries: [tag, type, count, value or offset]. */
const createJpeg = (makerNote: number[], signature: string) => {
  const tiff = new Uint8Array(400);
  const view = new DataView(tiff.buffer);
  const write = (offset: number, text: string) =>
    tiff.set(new TextEncoder().encode(text), offset);
  const directory = (offset: number, entries: number[][]) => {
    view.setUint16(offset, entries.length, true);
    for (const [i, [tag, type, count, value]] of entries.entries()) {
      const start = offset + 2 + i * 12;
      view.setUint16(start, tag, true);
      view.setUint16(start + 2, type, true);
      view.setUint32(start + 4, count, true);
      view.setUint32(start + 8, value, true);
    }
  };
  write(0, 'II*\0');
  view.setUint32(4, 8, true);
  directory(8, [
    [0x01_0f, 2, 6, 100],
    [0x01_10, 2, 6, 110],
    [0x01_12, 3, 1, 6],
    [0x87_69, 4, 1, 60],
  ]);
  directory(60, [
    [0x92_7c, 7, 200, 150],
    [0xa4_05, 3, 1, 24],
  ]);
  write(100, 'Maker\0');
  write(110, 'Model\0');
  write(150, signature);
  directory(162, [makerNote]);
  for (let i = 0; i < 12; i++) {
    view.setUint32(300 + i * 4, i * 100, true);
  }
  const app1 = [
    0xff,
    0xe1,
    (tiff.length + 8) >> 8,
    (tiff.length + 8) & 0xff,
    0x45,
    0x78,
    0x69,
    0x66,
    0,
    0,
    ...tiff,
  ];
  const frame = [
    0xff, 0xc0, 0, 17, 8, 0x04, 0x70, 0x0e, 0x78, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ];
  return new Uint8Array([0xff, 0xd8, ...app1, ...frame]);
};

test('reads the metadata of Panasonic cameras', () => {
  assert.deepEqual(
    parseMetadata(createJpeg([0x94, 3, 1, 160], 'Panasonic\0\0\0')),
    {
      make: 'Maker',
      model: 'Model',
      width: 3704,
      height: 1136,
      orientation: 6,
      focalLength35mm: 24,
      recordedAngle: 160,
    },
  );
});

test('reads the metadata of Sony cameras', () => {
  const { frames } = parseMetadata(
    createJpeg([0x10_03, 7, 48, 300], 'SONY DSC \0\0\0'),
  );
  assert.deepEqual(frames, {
    width: 800,
    height: 900,
    sourceWidth: 1000,
    sourceHeight: 1100,
  });
});

test('ignores files that are damaged or not a JPEG', () => {
  const jpeg = createJpeg([0x94, 3, 1, 160], 'Panasonic\0\0\0');
  for (let length = 0; length < jpeg.length; length += 7) {
    assert.doesNotThrow(() => parseMetadata(jpeg.subarray(0, length)));
  }
  assert.deepEqual(parseMetadata(new TextEncoder().encode('GIF89a......')), {});
});
