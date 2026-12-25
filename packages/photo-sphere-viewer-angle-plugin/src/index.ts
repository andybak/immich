import { DEFAULTS, registerButton } from '@photo-sphere-viewer/core';
import { AngleButton } from './AngleButton.ts';

DEFAULTS.lang[AngleButton.id] = 'Panorama angle';
registerButton(AngleButton);

export {
  AngleChangedEvent,
  AnglePlugin,
  type AnglePluginConfig,
} from './AnglePlugin.ts';
export {
  cameras,
  findCamera,
  type Camera,
  type CameraAngle,
} from './cameras.ts';
export {
  estimateAngle,
  isPanoramaShape,
  toPanoData,
  type AngleEstimate,
  type AngleSource,
} from './estimate.ts';
export {
  loadMetadata,
  parseMetadata,
  type PanoramaMetadata,
} from './metadata.ts';
export { isSphere } from './sphere.ts';
