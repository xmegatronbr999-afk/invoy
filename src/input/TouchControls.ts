import type { EventBus } from '../core/EventBus';
import type { JoystickConfig } from './InputManager';

/**
 * On-screen virtual joystick view. Owns the joystick DOM element and its nub,
 * manages visibility for touch devices, and produces the JoystickConfig consumed
 * by InputManager. No scene logic lives here — it only reflects input state.
 */
export class TouchControls {
  readonly element: HTMLElement;
  readonly radius = 42;
  private nub: HTMLElement;
  private visible = false;

  constructor(bus: EventBus, root: HTMLElement) {
    this.element = document.createElement('div');
    this.element.className = 'joystick';
    this.nub = document.createElement('div');
    this.nub.className = 'joystick__nub';
    this.element.appendChild(this.nub);
    root.appendChild(this.element);

    const isTouch =
      (typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0) ||
      'ontouchstart' in (globalThis as Record<string, unknown>);
    if (isTouch) this.reveal();

    // Reveal on first touch interaction (covers hybrid devices / late detection).
    bus.on('input:pointerdown', () => {
      if (!this.visible) this.reveal();
    });
  }

  reveal(): void {
    this.visible = true;
    this.element.classList.add('visible');
  }

  private onVisual = (ox: number, oy: number, _active: boolean): void => {
    this.nub.style.transform = `translate(calc(-50% + ${ox}px), calc(-50% + ${oy}px))`;
  };

  getConfig(): JoystickConfig {
    return { element: this.element, radius: this.radius, onVisual: this.onVisual };
  }
}
