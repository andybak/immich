<script lang="ts">
  import AssetViewerEvents from '#lib/components/AssetViewerEvents.svelte';
  import { assetViewerManager, type Faces } from '#lib/managers/asset-viewer-manager.svelte.ts';
  import { ocrManager } from '#lib/stores/ocr.svelte.ts';
  import { alwaysLoadOriginalFile } from '#lib/stores/preferences.store.ts';
  import { loadCardboardPhoto, type CardboardPhoto } from '#lib/utils/cardboard-photo.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import { calculateBoundingBoxMatrix, getOcrBoundingBoxes, type Point } from '#lib/utils/ocr-utils.ts';
  import type { AssetOcrResponseDto } from '@immich/sdk';
  import { shortcuts } from '@immich/ui';
  import { mdiVirtualReality, mdiVolumeHigh } from '@mdi/js';
  import {
    EquirectangularAdapter,
    Viewer,
    events,
    type AdapterConstructor,
    type NavbarCustomButton,
    type PanoData,
    type PanoDataProvider,
    type PluginConstructor,
  } from '@photo-sphere-viewer/core';
  import '@photo-sphere-viewer/core/index.css';
  import { GyroscopePlugin } from '@photo-sphere-viewer/gyroscope-plugin';
  import { MarkersPlugin } from '@photo-sphere-viewer/markers-plugin';
  import '@photo-sphere-viewer/markers-plugin/index.css';
  import { ResolutionPlugin } from '@photo-sphere-viewer/resolution-plugin';
  import { SettingsPlugin } from '@photo-sphere-viewer/settings-plugin';
  import '@photo-sphere-viewer/settings-plugin/index.css';
  import { escape, isNil } from 'lodash-es';
  import { AngleChangedEvent, AnglePlugin } from 'photo-sphere-viewer-angle-plugin';
  import { onDestroy, onMount } from 'svelte';
  import { t } from 'svelte-i18n';

  // Adapted as well as possible from classlist 'border-solid border-white border-3 rounded-lg'
  const FACE_BOX_SVG_STYLE = {
    fill: 'rgba(0, 0, 0, 0)',
    stroke: '#ffffff',
    strokeWidth: '3px',
    strokeLinejoin: 'round',
  };

  // Adapted as well as possible from classlist 'border-2 border-blue-500 bg-blue-500/10 hover:border-blue-600 hover:border-3'
  const OCR_BOX_SVG_STYLE = {
    fill: 'var(--color-blue-500)',
    fillOpacity: '0.1',
    stroke: 'var(--color-blue-500)',
    strokeWidth: '2px',
  };

  const OCR_TOOLTIP_HTML_CLASS =
    'flex items-center justify-center text-white bg-black/50 cursor-text pointer-events-auto whitespace-pre-wrap wrap-break-word select-text';

  type Props = {
    panorama: string | { source: string };
    originalPanorama?: string | { source: string };
    adapter?: AdapterConstructor | [AdapterConstructor, unknown];
    plugins?: (PluginConstructor | [PluginConstructor, unknown])[];
    navbar?: boolean;
    ocrData?: AssetOcrResponseDto[];
    estimateAngle?: boolean;
  };

  let {
    panorama,
    originalPanorama,
    adapter = EquirectangularAdapter,
    plugins = [],
    navbar = false,
    ocrData = [],
    estimateAngle = false,
  }: Props = $props();

  let container: HTMLDivElement | undefined = $state();
  let viewer: Viewer;

  let animationInProgress: { cancel: () => void } | undefined;

  $effect(() => {
    const faces: Faces[] = assetViewerManager.highlightedFaces;

    if (animationInProgress) {
      animationInProgress.cancel();
      animationInProgress = undefined;
    }
    if (!viewer || !viewer.state.textureData || !viewer.getPlugin(MarkersPlugin)) {
      return;
    }
    const markersPlugin = viewer.getPlugin<MarkersPlugin>(MarkersPlugin);

    // croppedWidth is the size of the texture, which might be cropped to be less than 360/180 degrees.
    // This is what we want because the facial recognition is done on the image, not the sphere.
    const currentTextureWidth = viewer.state.textureData.panoData.croppedWidth;

    markersPlugin.clearMarkers();
    for (const [index, face] of faces.entries()) {
      const { boundingBoxX1: x1, boundingBoxY1: y1, boundingBoxX2: x2, boundingBoxY2: y2 } = face;
      const ratio = currentTextureWidth / face.imageWidth;
      // Pixel values are translated to spherical coordinates and only then added to the panorama;
      // no need to recalculate when the texture image changes to the original size.
      markersPlugin.addMarker({
        id: `face_${index}`,
        polygonPixels: [
          [x1 * ratio, y1 * ratio],
          [x2 * ratio, y1 * ratio],
          [x2 * ratio, y2 * ratio],
          [x1 * ratio, y2 * ratio],
        ],
        svgStyle: FACE_BOX_SVG_STYLE,
      });
    }

    // Smoothly pan to the highlighted (hovered-over) face.
    if (faces.length === 1) {
      const { boundingBoxX1: x1, boundingBoxY1: y1, boundingBoxX2: x2, boundingBoxY2: y2, imageWidth: w } = faces[0];
      const ratio = currentTextureWidth / w;
      const x = ((x1 + x2) * ratio) / 2;
      const y = ((y1 + y2) * ratio) / 2;
      animationInProgress = viewer.animate({
        textureX: x,
        textureY: y,
        zoom: Math.min(viewer.getZoomLevel(), 75),
        speed: 500,
      });
    }
  });

  $effect(() => {
    updateOcrBoxes(ocrManager.showOverlay && ocrData.length > 0);
  });

  /** Use updateOnly=true on zoom, pan, or resize. */
  const updateOcrBoxes = (showOverlay: boolean, updateOnly = false) => {
    if (!viewer || !viewer.state.textureData || !viewer.getPlugin(MarkersPlugin)) {
      return;
    }
    const markersPlugin = viewer.getPlugin<MarkersPlugin>(MarkersPlugin);
    if (!showOverlay) {
      markersPlugin.clearMarkers();
      return;
    }
    if (!updateOnly) {
      markersPlugin.clearMarkers();
    }

    const boxes = getOcrBoundingBoxes(ocrData, {
      width: viewer.state.textureData.panoData.croppedWidth,
      height: viewer.state.textureData.panoData.croppedHeight,
    });

    for (const [index, box] of boxes.entries()) {
      const points = box.points.map((p) => texturePointToViewerPoint(viewer, p));
      const { matrix, width, height } = calculateBoundingBoxMatrix(points);

      const fontSize = (1.4 * width) / box.text.length; // fits almost all strings within the box, depends on font family
      const transform = `matrix3d(${matrix.join(',')})`;
      const content = `<div class="${OCR_TOOLTIP_HTML_CLASS}" style="font-size: ${fontSize}px; width: ${width}px; height: ${height}px; transform: ${transform}; transform-origin: 0 0;">${escape(box.text)}</div>`;

      if (updateOnly) {
        markersPlugin.updateMarker({
          id: `box_${index}`,
          polygonPixels: box.points.map((b) => [b.x, b.y]),
          tooltip: { content },
        });
      } else {
        markersPlugin.addMarker({
          id: `box_${index}`,
          polygonPixels: box.points.map((b) => [b.x, b.y]),
          svgStyle: OCR_BOX_SVG_STYLE,
          tooltip: { content, trigger: 'click' },
        });
      }
    }
  };

  const texturePointToViewerPoint = (viewer: Viewer, point: Point) => {
    const spherical = viewer.dataHelper.textureCoordsToSphericalCoords({ textureX: point.x, textureY: point.y });
    return viewer.dataHelper.sphericalCoordsToViewerCoords(spherical);
  };

  const onZoom = () => {
    viewer?.animate({ zoom: assetViewerManager.zoom > 1 ? 50 : 83.3, speed: 250 });
  };

  const getPanoData = <T extends { poseHeading?: number | null; initialHeading?: number | null }>(
    _: HTMLImageElement,
    xmpData?: T,
  ) => {
    if (!xmpData || isNil(xmpData.initialHeading) || !isNil(xmpData.poseHeading)) {
      return xmpData;
    }

    return { ...xmpData, poseHeading: 180 };
  };

  const navbarButtons: (string | NavbarCustomButton)[] = [];
  const addNavbarButton = (button: string | NavbarCustomButton) => {
    if (isDestroyed) {
      return;
    }
    navbarButtons.push(button);
    viewer.setOption('navbar', [...navbarButtons]);
    viewer.navbar.show();
  };

  /** The gyroscope can only be started by a user gesture, so show a button on devices that have one. */
  const addGyroscopeButton = async () => {
    if (await viewer.getPlugin<GyroscopePlugin>(GyroscopePlugin).isSupported()) {
      addNavbarButton('gyroscope');
    }
  };

  const addXrButton = async () => {
    // eslint-disable-next-line compat/compat
    const isSupported = await navigator.xr?.isSessionSupported('immersive-vr').catch(() => false);
    if (isSupported) {
      addNavbarButton({
        id: 'xr',
        title: $t('view_in_vr'),
        content: `<svg viewBox="0 0 24 24"><path fill="currentColor" d="${mdiVirtualReality}" /></svg>`,
        onClick: () => void enterXr(),
      });
    }
  };

  let cardboardPhoto: CardboardPhoto | undefined;
  let audio: HTMLAudioElement | undefined;
  const abortController = new AbortController();

  const addCardboardFeatures = async () => {
    if (typeof originalPanorama !== 'string') {
      return;
    }
    cardboardPhoto = await loadCardboardPhoto(originalPanorama, abortController.signal).catch(() => undefined);
    if (!cardboardPhoto?.audio || isDestroyed) {
      return;
    }

    audio = new Audio(URL.createObjectURL(cardboardPhoto.audio));
    audio.loop = true;
    const updateButton = () => viewer.navbar.getButton('sound', false)?.toggleActive(!audio?.paused);
    audio.addEventListener('play', updateButton);
    audio.addEventListener('pause', updateButton);
    addNavbarButton({
      id: 'sound',
      title: $t('play_sound'),
      content: `<svg viewBox="0 0 24 24"><path fill="currentColor" d="${mdiVolumeHigh}" /></svg>`,
      onClick: () => void (audio?.paused ? audio.play().catch(() => {}) : audio?.pause()),
    });
  };

  const removeCardboardFeatures = () => {
    abortController.abort();
    if (audio) {
      audio.pause();
      URL.revokeObjectURL(audio.src);
      audio = undefined;
    }
  };

  let xrSession: XRSession | undefined;
  const enterXr = async () => {
    const panoData = viewer.state.textureData?.panoData as Required<PanoData> | undefined;
    if (!panoData || xrSession) {
      return;
    }

    try {
      // eslint-disable-next-line compat/compat
      const session = await navigator.xr!.requestSession('immersive-vr');
      xrSession = session;
      session.addEventListener('end', () => (xrSession = undefined));
      viewer.getPlugin<GyroscopePlugin>(GyroscopePlugin).stop();
      if (audio?.paused) {
        session.addEventListener('end', () => audio?.pause());
        void audio.play().catch(() => {});
      }

      const { textureX } = viewer.dataHelper.sphericalCoordsToTextureCoords({
        yaw: viewer.getPosition().yaw,
        pitch: 0,
      });
      const { showPanoramaInXr } = await import('#lib/utils/panorama-xr.ts');
      await showPanoramaInXr({
        session,
        panorama: (originalPanorama ?? panorama) as string,
        panoData,
        rightEyePanorama: cardboardPhoto?.rightEye,
        heading: (panoData.croppedX + (textureX ?? panoData.croppedWidth / 2)) / panoData.fullWidth,
      });
    } catch (error) {
      handleError(error, $t('errors.unable_to_view_in_vr'));
      await xrSession?.end();
    }
  };

  let isDestroyed = false;
  let hasChangedResolution: boolean = false;
  onMount(() => {
    if (!container) {
      return;
    }

    viewer = new Viewer({
      adapter,
      plugins: [
        GyroscopePlugin,
        MarkersPlugin,
        SettingsPlugin,
        ...(estimateAngle
          ? [
              AnglePlugin.withConfig({
                metadataUrl: typeof originalPanorama === 'string' ? originalPanorama : undefined,
              }),
            ]
          : []),
        [
          ResolutionPlugin,
          {
            defaultResolution: $alwaysLoadOriginalFile && originalPanorama ? 'original' : 'default',
            resolutions: [
              {
                id: 'default',
                label: 'Default',
                panorama,
              },
              ...(originalPanorama
                ? [
                    {
                      id: 'original',
                      label: 'Original',
                      panorama: originalPanorama,
                    },
                  ]
                : []),
            ],
          },
        ],
        ...plugins,
      ],
      container,
      panoData: getPanoData as PanoDataProvider,
      touchmoveTwoFingers: false,
      mousewheelCtrlKey: false,
      navbar,
      lang: { angle: $t('panorama_angle') },
      minFov: 15,
      maxFov: 90,
      zoomSpeed: 0.5,
      fisheye: false,
    });
    if (!navbar) {
      if (estimateAngle) {
        addNavbarButton('angle');
      }
      void addGyroscopeButton();
      void addXrButton();
      void addCardboardFeatures();
    }
    const resolutionPlugin = viewer.getPlugin<ResolutionPlugin>(ResolutionPlugin);
    const zoomHandler = ({ zoomLevel }: events.ZoomUpdatedEvent) => {
      // zoomLevel is 0-100
      assetViewerManager.zoom = zoomLevel / 50;

      if (Math.round(zoomLevel) >= 75 && !hasChangedResolution) {
        // Replace the preview with the original
        void resolutionPlugin.setResolution('original');
        hasChangedResolution = true;
      }
    };

    if (originalPanorama && !$alwaysLoadOriginalFile) {
      viewer.addEventListener(events.ZoomUpdatedEvent.type, zoomHandler, { passive: true });
    }

    const onReadyHandler = () => updateOcrBoxes(ocrManager.showOverlay, false);
    const updateHandler = () => updateOcrBoxes(ocrManager.showOverlay, true);
    if (estimateAngle) {
      viewer.getPlugin<AnglePlugin>(AnglePlugin).addEventListener(AngleChangedEvent.type, onReadyHandler);
    }
    viewer.addEventListener(events.ReadyEvent.type, onReadyHandler);
    viewer.addEventListener(events.PositionUpdatedEvent.type, updateHandler);
    viewer.addEventListener(events.SizeUpdatedEvent.type, updateHandler);
    viewer.addEventListener(events.ZoomUpdatedEvent.type, updateHandler, { passive: true });

    return () => {
      viewer.removeEventListener(events.ReadyEvent.type, onReadyHandler);
      viewer.removeEventListener(events.PositionUpdatedEvent.type, updateHandler);
      viewer.removeEventListener(events.SizeUpdatedEvent.type, updateHandler);
      viewer.removeEventListener(events.ZoomUpdatedEvent.type, updateHandler);
      viewer.removeEventListener(events.ZoomUpdatedEvent.type, zoomHandler);
    };
  });

  onDestroy(() => {
    isDestroyed = true;
    void xrSession?.end();
    removeCardboardFeatures();
    if (viewer) {
      viewer.destroy();
    }
    assetViewerManager.clearHighlightedFaces();
    assetViewerManager.hideHiddenPeople();
    assetViewerManager.zoom = 1;
  });
</script>

<AssetViewerEvents {onZoom} />

<svelte:document {@attach shortcuts([{ shortcut: { key: 'z' }, onShortcut: onZoom, preventDefault: true }])} />
<div class="mb-0 size-full" bind:this={container}></div>

<style>
  /* Reset the default tooltip styling */
  :global(.psv-tooltip) {
    top: 0 !important;
    left: 0 !important;
    background: none;
    box-shadow: none;
    width: 0;
    height: 0;
  }

  :global(.psv-tooltip-content) {
    font: var(--font-normal);
    padding: 0;
    text-shadow: none;
  }

  :global(.psv-tooltip-arrow) {
    display: none;
  }
</style>
