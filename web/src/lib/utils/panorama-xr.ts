import type { PanoData } from '@photo-sphere-viewer/core';
import {
  ImageLoader,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  SRGBColorSpace,
  Scene,
  SphereGeometry,
  Texture,
  WebGLRenderer,
} from 'three';

type PanoramaXrOptions = {
  session: XRSession;
  panorama: string;
  /** The panorama for the right eye, if it is different from that for the left one. */
  rightEyePanorama?: Blob;
  panoData: Required<PanoData>;
  /** Horizontal position in the full panorama to start at, from 0 to 1. */
  heading: number;
};

const SPHERE_RADIUS = 100;

// Layers that three.js shows to only one eye
const LEFT_EYE_LAYER = 1;
const RIGHT_EYE_LAYER = 2;

/** Get the part of a sphere, seen from the inside, that is covered by the panorama. */
export const createPanoramaGeometry = (panoData: Required<PanoData>, heading: number) => {
  const { fullWidth, fullHeight, croppedX, croppedY, croppedWidth, croppedHeight } = panoData;
  const geometry = new SphereGeometry(
    SPHERE_RADIUS,
    128,
    64,
    (croppedX / fullWidth) * 2 * Math.PI,
    (croppedWidth / fullWidth) * 2 * Math.PI,
    (croppedY / fullHeight) * Math.PI,
    (croppedHeight / fullHeight) * Math.PI,
  );
  geometry.scale(-1, 1, 1);
  // The viewer starts out looking towards -z, which is at three quarters of an unrotated panorama.
  geometry.rotateY((heading - 0.75) * 2 * Math.PI);
  return geometry;
};

/** Load a texture, scaled down if it is larger than the device can display. */
const loadTexture = async (url: string, { capabilities }: WebGLRenderer) => {
  const image = await new ImageLoader().loadAsync(url);
  const scale = capabilities.maxTextureSize / Math.max(image.width, image.height);
  let source: HTMLImageElement | HTMLCanvasElement = image;
  if (scale < 1) {
    source = document.createElement('canvas');
    source.width = Math.floor(image.width * scale);
    source.height = Math.floor(image.height * scale);
    source.getContext('2d')!.drawImage(image, 0, 0, source.width, source.height);
  }

  const texture = new Texture(source);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = capabilities.getMaxAnisotropy();
  texture.needsUpdate = true;
  return texture;
};

/** Render the panorama to an immersive session until that session ends. */
export const showPanoramaInXr = async ({
  session,
  panorama,
  rightEyePanorama,
  panoData,
  heading,
}: PanoramaXrOptions) => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const geometry = createPanoramaGeometry(panoData, heading);
  const renderer = new WebGLRenderer({ antialias: true });

  const textures: Texture[] = [];
  const materials: MeshBasicMaterial[] = [];

  let isEnded = false;
  session.addEventListener('end', () => {
    isEnded = true;
    renderer.setAnimationLoop(null);
    geometry.dispose();
    for (const disposable of [...textures, ...materials]) {
      disposable.dispose();
    }
    renderer.dispose();
  });

  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local');
  await renderer.xr.setSession(session);
  renderer.setAnimationLoop(() => renderer.render(scene, camera));

  const addPanorama = async (url: string, layer?: number) => {
    const texture = await loadTexture(url, renderer);
    if (isEnded) {
      texture.dispose();
      return;
    }
    const material = new MeshBasicMaterial({ map: texture });
    textures.push(texture);
    materials.push(material);

    const mesh = new Mesh(geometry, material);
    if (layer !== undefined) {
      mesh.layers.set(layer);
    }
    scene.add(mesh);
  };

  if (!rightEyePanorama) {
    await addPanorama(panorama);
    return;
  }

  const rightEyeUrl = URL.createObjectURL(rightEyePanorama);
  try {
    await Promise.all([addPanorama(panorama, LEFT_EYE_LAYER), addPanorama(rightEyeUrl, RIGHT_EYE_LAYER)]);
  } finally {
    URL.revokeObjectURL(rightEyeUrl);
  }
};
