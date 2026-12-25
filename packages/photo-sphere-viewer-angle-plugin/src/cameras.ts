/** How the angle of a camera's panoramas is found. */
export type CameraAngle =
  /** Degrees covered by each pixel along the sweep, for cameras that always use the same scale. */
  | { type: 'scale'; degreesPerPixel: number }
  /** The camera records the angle of the sweep itself. */
  | { type: 'recorded' }
  /**
   * The camera records the size of the frames the panorama was made from. The value is the focal length as a fraction of
   * the width of a frame.
   */
  | { type: 'frames'; focalLength: number };

export type Camera = {
  /** Model names as they appear in the Exif data. */
  models: string[];
  name: string;
  angle: CameraAngle;
  /** Ordinary photos of the camera are never wider than this, so anything wider is a panorama. */
  widestPhoto?: number;
  /** How the value was found: the number of panoramas that were measured, and what is known about its accuracy. */
  evidence: { panoramas: number; note: string };
};

/**
 * Cameras that have been investigated. Use tools/calibrate.py to measure a new one: it needs a panorama and a few
 * ordinary photos of the same scene.
 */
export const cameras: Camera[] = [
  {
    models: ['DMC-TZ60', 'DMC-ZS40'],
    name: 'Panasonic Lumix TZ60',
    angle: { type: 'scale', degreesPerPixel: 0.055 },
    widestPhoto: 16 / 9,
    evidence: {
      panoramas: 17,
      note: 'The recorded angle is about a quarter too small and stops at 180. A sweep of more than a full turn, with the same scenery at both ends, gives 0.052.',
    },
  },
  {
    models: ['DMC-GX80', 'DMC-GX85', 'DMC-GX7MK2'],
    name: 'Panasonic Lumix GX80',
    angle: { type: 'recorded' },
    widestPhoto: 16 / 9,
    evidence: {
      panoramas: 23,
      note: 'The recorded angle agrees with the measurements, and sweeps stop at 180.',
    },
  },
  {
    models: ['DMC-TZ80', 'DMC-ZS60'],
    name: 'Panasonic Lumix TZ80',
    angle: { type: 'recorded' },
    widestPhoto: 16 / 9,
    evidence: {
      panoramas: 3,
      note: 'The recorded angle agrees with the measurements, and sweeps stop at 180.',
    },
  },
  {
    models: ['DSC-HX7V'],
    name: 'Sony Cyber-shot HX7V',
    angle: { type: 'frames', focalLength: 0.78 },
    widestPhoto: 16 / 9,
    evidence: { panoramas: 14, note: 'Measurements vary by about 25%.' },
  },
  {
    models: ['GT-I9000'],
    name: 'Samsung Galaxy S',
    angle: { type: 'scale', degreesPerPixel: 0.104 },
    widestPhoto: 5 / 3,
    evidence: { panoramas: 5, note: 'Four of the five are within 5%.' },
  },
  {
    models: ['Nothing Phone (3a)', 'A059'],
    name: 'Nothing Phone (3a)',
    angle: { type: 'scale', degreesPerPixel: 0.0325 },
    evidence: {
      panoramas: 7,
      note: 'Sweeps stop at 10144 pixels, just short of a full turn. The height varies because the edges are trimmed.',
    },
  },
];

export const findCamera = (model?: string | null) => {
  const name = model?.trim().toLowerCase();
  return name
    ? cameras.find(({ models }) =>
        models.some((model) => model.toLowerCase() === name),
      )
    : undefined;
};
