import { AbstractButton, type Navbar } from '@photo-sphere-viewer/core';
import { AngleChangedEvent, type AnglePlugin } from './AnglePlugin.ts';

/** Slider for the angle, hidden for images with panorama metadata. */
export class AngleButton extends AbstractButton {
  static override readonly id = 'angle';

  private readonly plugin?: AnglePlugin;
  private readonly input = document.createElement('input');
  private readonly label = document.createElement('span');

  constructor(navbar: Navbar) {
    super(navbar, {
      className: 'psv-angle-button',
      collapsable: false,
      tabbable: false,
    });
    this.plugin = this.viewer.getPlugin<AnglePlugin>('angle');

    Object.assign(this.container.style, {
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      width: 'auto',
    });
    Object.assign(this.input, {
      type: 'range',
      min: '10',
      max: '360',
      step: '1',
    });
    Object.assign(this.input.style, { width: '110px', cursor: 'pointer' });
    this.input.setAttribute(
      'aria-label',
      this.container.title || 'Panorama angle',
    );
    Object.assign(this.label.style, {
      minWidth: '3em',
      fontVariantNumeric: 'tabular-nums',
    });
    this.container.append(this.input, this.label);
    this.state.width = this.container.offsetWidth;

    this.input.addEventListener('input', () =>
      this.plugin?.setAngle(this.input.valueAsNumber),
    );
    this.container.addEventListener('dblclick', () =>
      this.plugin?.resetAngle(),
    );
    // Arrow keys change the slider and should not reach shortcuts of the page.
    this.input.addEventListener('keydown', (event) => {
      if (event.key.startsWith('Arrow')) {
        event.stopPropagation();
      }
    });

    this.plugin?.addEventListener(AngleChangedEvent.type, this);
    this.refresh();
  }

  override destroy() {
    this.plugin?.removeEventListener(AngleChangedEvent.type, this);
    super.destroy();
  }

  override isSupported() {
    return !!this.plugin;
  }

  handleEvent(event: Event) {
    if (event instanceof AngleChangedEvent) {
      this.refresh();
    }
  }

  override onClick() {
    // handled by the slider
  }

  private refresh() {
    const { angle, maxAngle } = this.plugin ?? {};
    this.container.style.visibility = angle ? '' : 'hidden';
    if (angle && maxAngle) {
      this.input.max = `${Math.floor(maxAngle)}`;
      this.input.valueAsNumber = Math.round(angle);
      this.label.textContent = `${Math.round(angle)}°`;
    }
  }
}
