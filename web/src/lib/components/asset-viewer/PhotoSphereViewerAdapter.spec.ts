import PhotoSphereViewerAdapter from '#lib/components/asset-viewer/PhotoSphereViewerAdapter.svelte';
import { loadCardboardPhoto } from '#lib/utils/cardboard-photo.ts';
import { test } from '#test/unit/fixtures.ts';
import { afterEach, expect, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';

vi.mock('#lib/utils/cardboard-photo.ts', () => ({ loadCardboardPhoto: vi.fn() }));

const getPanorama = () => {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 32;
  canvas.getContext('2d')!.fillRect(0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg');
};

const stubDeviceOrientation = (requestPermission?: () => Promise<string>) =>
  vi.stubGlobal('DeviceOrientationEvent', Object.assign(class extends Event {}, { requestPermission }));

const gyroscopeButton = page.getByTitle('Gyroscope');
const clickGyroscopeButton = () => (gyroscopeButton.element() as HTMLElement).click();

const stubXr = (isSupported: boolean) => {
  const xr = { isSessionSupported: vi.fn().mockResolvedValue(isSupported), requestSession: vi.fn() };
  Object.defineProperty(navigator, 'xr', { value: xr, configurable: true });
  return xr;
};

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'xr');
});

test('toggles the gyroscope after asking for permission', async () => {
  const requestPermission = vi.fn().mockResolvedValue('granted');
  stubDeviceOrientation(requestPermission);

  await render(PhotoSphereViewerAdapter, { panorama: getPanorama() });
  await expect.element(gyroscopeButton).toBeInTheDocument();
  expect(requestPermission).not.toHaveBeenCalled();

  clickGyroscopeButton();
  await expect.element(gyroscopeButton).toHaveClass('psv-button--active');
  expect(requestPermission).toHaveBeenCalled();

  clickGyroscopeButton();
  await expect.element(gyroscopeButton).not.toHaveClass('psv-button--active');
});

test('does not show the gyroscope button on devices without a gyroscope', async () => {
  stubDeviceOrientation();

  const { container } = await render(PhotoSphereViewerAdapter, { panorama: getPanorama() });
  dispatchEvent(new Event('deviceorientation'));
  await expect.poll(() => container.querySelector('canvas')).not.toBeNull();

  await expect.element(gyroscopeButton).not.toBeInTheDocument();
});

test('requests an immersive session from the VR button', async () => {
  const xr = stubXr(true);
  xr.requestSession.mockReturnValue(Promise.withResolvers().promise);

  await render(PhotoSphereViewerAdapter, { panorama: getPanorama() });
  const button = page.getByTitle('view_in_vr');
  await expect.element(button).toBeInTheDocument();
  expect(xr.requestSession).not.toHaveBeenCalled();

  await expect
    .poll(() => {
      (button.element() as HTMLElement).click();
      return xr.requestSession.mock.calls;
    })
    .toContainEqual(['immersive-vr']);
});

test('does not show the VR button when immersive sessions are not supported', async () => {
  const xr = stubXr(false);

  await render(PhotoSphereViewerAdapter, { panorama: getPanorama() });
  await expect.poll(() => xr.isSessionSupported.mock.settledResults.length).toBe(1);

  await expect.element(page.getByTitle('view_in_vr')).not.toBeInTheDocument();
});

test('plays the sound of a Cardboard Camera photo', async () => {
  vi.mocked(loadCardboardPhoto).mockResolvedValue({ audio: new Blob(['sound'], { type: 'audio/mp4' }) });
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event('play'));
    return Promise.resolve();
  });

  await render(PhotoSphereViewerAdapter, { panorama: getPanorama(), originalPanorama: getPanorama() });
  const button = page.getByTitle('play_sound');
  await expect.element(button).toBeInTheDocument();
  expect(play).not.toHaveBeenCalled();

  (button.element() as HTMLElement).click();
  expect(play).toHaveBeenCalledOnce();
});

const getStrip = () => {
  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 200;
  canvas.getContext('2d')!.fillRect(0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg');
};

test('estimates the angle of an image without panorama metadata and lets the user change it', async () => {
  await render(PhotoSphereViewerAdapter, { panorama: getStrip(), originalPanorama: getStrip(), estimateAngle: true });
  const slider = page.getByRole('slider', { name: 'panorama_angle' });
  await expect.element(slider).toHaveValue('186');
  await expect.element(page.getByText('186°')).toBeInTheDocument();

  const element = slider.element() as HTMLInputElement;
  element.value = '240';
  element.dispatchEvent(new Event('input'));
  await expect.element(page.getByText('240°')).toBeInTheDocument();

  element.dispatchEvent(new Event('dblclick', { bubbles: true }));
  await expect.element(page.getByText('186°')).toBeInTheDocument();
});

test('does not show the angle of a regular panorama', async () => {
  const { container } = await render(PhotoSphereViewerAdapter, { panorama: getPanorama() });
  await expect.poll(() => container.querySelector('canvas')).not.toBeNull();

  await expect.element(page.getByRole('slider', { name: 'panorama_angle' })).not.toBeInTheDocument();
});
