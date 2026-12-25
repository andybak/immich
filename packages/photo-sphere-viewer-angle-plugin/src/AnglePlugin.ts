import {
  AbstractConfigurablePlugin,
  TypedEvent,
  utils,
  type AbstractAdapter,
  type PanoData,
  type PanoDataProvider,
  type PluginConstructor,
  type Viewer,
} from '@photo-sphere-viewer/core';
import type { Mesh } from 'three';
import {
  estimateAngle,
  getMaxAngle,
  toPanoData,
  type AngleEstimate,
} from './estimate.ts';
import { loadMetadata, type PanoramaMetadata } from './metadata.ts';
import { isSphere } from './sphere.ts';

export type AnglePluginConfig = {
  /** Address of the original file, to read the metadata from. Only the start of it is downloaded. */
  metadataUrl?: string;
  /** Metadata of the original file, when it is already known. */
  metadata?: PanoramaMetadata;
};

export class AngleChangedEvent extends TypedEvent<AnglePlugin> {
  static override readonly type = 'angle-changed';
  override type!: 'angle-changed';

  constructor(
    public readonly angle: number,
    public readonly maxAngle: number,
  ) {
    super(AngleChangedEvent.type);
  }
}

type Size = { width: number; height: number };

const getConfig = utils.getConfigParser<AnglePluginConfig>({
  metadataUrl: undefined!,
  metadata: undefined!,
});

const checkSphere = (image: CanvasImageSource & Size) => {
  if (Math.abs(image.width / image.height - 2) >= 0.01) {
    return false;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 400;
  canvas.height = 200;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) {
    return false;
  }
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return isSphere(context.getImageData(0, 0, canvas.width, canvas.height));
};

/**
 * Shows images without panorama metadata at the angle they were probably taken at, and lets the viewer change it.
 * Images with panorama metadata are left alone.
 */
export class AnglePlugin extends AbstractConfigurablePlugin<
  AnglePluginConfig,
  AnglePluginConfig,
  never,
  AngleChangedEvent
> {
  static override readonly id = 'angle';
  static override readonly configParser = getConfig;

  static withConfig(config: AnglePluginConfig): [PluginConstructor, unknown] {
    return [AnglePlugin, config];
  }

  private readonly abortController = new AbortController();
  private metadata: PanoramaMetadata;
  private size?: Size;
  private isSphere = false;
  private selectedAngle?: number;

  constructor(viewer: Viewer, config: AnglePluginConfig = {}) {
    super(viewer, config);
    this.metadata = this.config.metadata ?? {};

    // This has to be done before other plugins are initialized, because they can start to load the panorama.
    const panoData = viewer.config.panoData as
      PanoData | PanoDataProvider | undefined;
    viewer.config.panoData = (image, xmpData) => {
      const data =
        typeof panoData === 'function' ? panoData(image, xmpData) : panoData;
      if (xmpData || data?.fullWidth || data?.fullHeight) {
        this.size = undefined;
        return data as PanoData;
      }
      this.size = { width: image.width, height: image.height };
      this.isSphere = checkSphere(image);
      queueMicrotask(() => this.notify());
      return { ...data, ...toPanoData(this.size, this.angle!) } as PanoData;
    };
  }

  override init() {
    super.init();
    if (!this.config.metadata && this.config.metadataUrl) {
      void loadMetadata(this.config.metadataUrl, this.abortController.signal)
        .then((metadata) => this.setMetadata(metadata))
        // The angle is based on the shape of the image without it.
        .catch(() => {});
    }
  }

  override destroy() {
    this.abortController.abort();
    super.destroy();
  }

  /** What the angle is based on. Undefined while there is no image, or for one with panorama metadata. */
  get estimate(): AngleEstimate | undefined {
    return this.size && estimateAngle(this.size, this.metadata, this.isSphere);
  }

  /** Degrees covered by the long side of the image. */
  get angle() {
    return (
      this.size &&
      Math.min(this.maxAngle!, this.selectedAngle ?? this.estimate!.angle)
    );
  }

  get maxAngle() {
    return this.size && getMaxAngle(this.size);
  }

  setAngle(angle: number) {
    this.selectedAngle = Math.max(1, angle);
    this.update();
  }

  /** Go back to the estimated angle. */
  resetAngle() {
    this.selectedAngle = undefined;
    this.update();
  }

  setMetadata(metadata: PanoramaMetadata) {
    this.metadata = metadata;
    this.update();
  }

  private notify() {
    if (this.size) {
      this.dispatchEvent(new AngleChangedEvent(this.angle!, this.maxAngle!));
    }
  }

  private update() {
    const panoData = this.viewer.state?.textureData?.panoData as
      PanoData | undefined;
    if (!this.size || !panoData) {
      return;
    }

    Object.assign(
      panoData,
      toPanoData(
        { width: panoData.croppedWidth!, height: panoData.croppedHeight! },
        this.angle!,
      ),
    );
    // Only the shape changes, so there is no need to load the image again.
    const { mesh } = this.viewer.renderer as unknown as { mesh?: Mesh };
    const { adapter } = this.viewer as unknown as {
      adapter: AbstractAdapter<unknown, unknown, unknown, Mesh>;
    };
    if (mesh) {
      const newMesh = adapter.createMesh(panoData);
      mesh.geometry.dispose();
      mesh.geometry = newMesh.geometry;
      for (const material of [newMesh.material].flat()) {
        material.dispose();
      }
      this.viewer.needsUpdate();
    }
    this.notify();
  }
}
