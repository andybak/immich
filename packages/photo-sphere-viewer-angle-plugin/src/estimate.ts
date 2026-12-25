import type { PanoData } from '@photo-sphere-viewer/core';
import { findCamera } from './cameras.ts';
import type { PanoramaMetadata } from './metadata.ts';

type Size = { width: number; height: number };

export type AngleSource = 'sphere' | 'camera' | 'lens' | 'default';

export type AngleEstimate = {
  /** Degrees covered by the long side of the image. */
  angle: number;
  source: AngleSource;
};

/** Phones held upright cover about this many degrees from top to bottom. */
const DEFAULT_HEIGHT = 62;

/** Part of the view of the lens that is left after stitching and trimming. */
const USED_LENS_ANGLE = 0.85;

// Sides of a 4:3 sensor with the same diagonal as 35 mm film
const SENSOR_LONG_SIDE = 34.6;
const SENSOR_SHORT_SIDE = 26;

/** Ordinary phone photos go up to 20:9. */
const WIDEST_PHONE_PHOTO = 2.25;

/** Makes of cameras that are normally held level. Phones are held upright for a sweep, but don't record that. */
const CAMERA_MAKES =
  /^(?:canon|casio|fuji|leica|nikon|olympus|om digital|panasonic|pentax|ricoh|sony)/i;

const isTurned = (orientation?: number) => !!orientation && orientation >= 5;

const toDegrees = (radians: number) => (radians * 180) / Math.PI;

const isTwoToOne = ({ width, height }: Size) =>
  Math.abs(width / height - 2) < 0.01;

/** Largest angle for the long side that fits on the sphere. */
export const getMaxAngle = ({ width, height }: Size) =>
  width >= height ? Math.min(360, (180 * width) / height) : 180;

const getCameraAngle = (size: Size, metadata: PanoramaMetadata) => {
  const camera = findCamera(metadata.model);
  switch (camera?.angle.type) {
    case 'scale': {
      const { width, height } =
        metadata.width && metadata.height ? (metadata as Size) : size;
      return Math.max(width, height) * camera.angle.degreesPerPixel;
    }
    case 'recorded': {
      return metadata.recordedAngle;
    }
    case 'frames': {
      const { frames } = metadata;
      return (
        frames &&
        toDegrees(
          Math.max(frames.sourceWidth, frames.sourceHeight) /
            (camera.angle.focalLength * frames.width),
        )
      );
    }
  }
};

const getLensAngle = (
  { width, height }: Size,
  { focalLength35mm, make, orientation }: PanoramaMetadata,
) => {
  if (!focalLength35mm) {
    return;
  }
  const isWide = width >= height;
  const isUpright = isTurned(orientation) || !CAMERA_MAKES.test(make ?? '');
  const side = isUpright === isWide ? SENSOR_LONG_SIDE : SENSOR_SHORT_SIDE;
  const across =
    toDegrees(2 * Math.atan(side / 2 / focalLength35mm)) * USED_LENS_ANGLE;
  return (across * Math.max(width, height)) / Math.min(width, height);
};

/**
 * Work out how much of the sphere an image covers.
 * @param size of the image as it is displayed
 */
export const estimateAngle = (
  size: Size,
  metadata: PanoramaMetadata = {},
  isSphere = false,
): AngleEstimate => {
  const max = getMaxAngle(size);
  if (isSphere && isTwoToOne(size)) {
    return { angle: 360, source: 'sphere' };
  }

  const cameraAngle = getCameraAngle(size, metadata);
  if (cameraAngle) {
    return { angle: Math.min(max, cameraAngle), source: 'camera' };
  }

  const lensAngle = getLensAngle(size, metadata);
  if (lensAngle) {
    return { angle: Math.min(max, lensAngle), source: 'lens' };
  }

  const ratio =
    Math.max(size.width, size.height) / Math.min(size.width, size.height);
  return { angle: Math.min(max, DEFAULT_HEIGHT * ratio), source: 'default' };
};

/** Whether an image without panorama metadata could be a panorama, judged by its shape. */
export const isPanoramaShape = (size: Size, model?: string | null) => {
  if (!(size.width > 0 && size.height > 0)) {
    return false;
  }
  const ratio =
    Math.max(size.width, size.height) / Math.min(size.width, size.height);
  const widestPhoto = findCamera(model)?.widestPhoto;
  return (
    isTwoToOne(size) ||
    ratio > (widestPhoto ? widestPhoto + 0.05 : WIDEST_PHONE_PHOTO)
  );
};

/** Position on the sphere of an image whose long side covers the angle, centered on the horizon. */
export const toPanoData = (
  { width, height }: Size,
  angle: number,
): Required<Pick<PanoData, PanoDataKey>> => {
  const fullHeight =
    width >= height
      ? Math.max(height, Math.ceil((width * 180) / angle))
      : Math.max(
          height,
          Math.ceil(width / 2),
          Math.round((height * 180) / angle),
        );
  const fullWidth = fullHeight * 2;
  return {
    fullWidth,
    fullHeight,
    croppedWidth: width,
    croppedHeight: height,
    croppedX: Math.floor((fullWidth - width) / 2),
    croppedY: Math.floor((fullHeight - height) / 2),
  };
};

type PanoDataKey =
  | 'fullWidth'
  | 'fullHeight'
  | 'croppedWidth'
  | 'croppedHeight'
  | 'croppedX'
  | 'croppedY';
