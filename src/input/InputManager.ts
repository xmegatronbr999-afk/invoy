import type { EventBus } from '../core/EventBus';
import { clamp } from '../utils/math';

interface PointerState {
  x: number;
  y: number;
  role: 'joystick' | 'camera' | 'ignore';
}

export interface JoystickConfig {
  element: HTMLElement;
  radius: number;
  /** Called with the (clamped) pixel offset of the stick from its centre. */
  onVisual?: (ox: number, oy: number, active: boolean) => void;
}

/**
 * Central input plumbing. Translates raw pointer/keyboard/wheel events into the
 * engine's four semantic inputs (move / look / zoom / pointer) so the rest of the
 * codebase never touches DOM events directly.
 *
 * Gesture classification:
 *   - Pointer inside the joystick element  → movement vector.
 *   - Pointer on the canvas (empty space)  → camera look (1 finger) or pinch zoom
 *     (2 fingers). Touches that land on UI panels are ignored.
 *   - WASD / arrow keys                    → movement vector (desktop preview).
 */
export class InputManager {
  private canvas: HTMLElement;
  private bus: EventBus;
  private joystick: JoystickConfig | null;

  private pointers = new Map<number, PointerState>();
  private lookPointerId: number | null = null;
  private pinchLastDist = 0;

  private keys = new Set<string>();

  constructor(canvas: HTMLElement, bus: EventBus, joystick: JoystickConfig | null = null) {
    this.canvas = canvas;
    this.bus = bus;
    this.joystick = joystick;
    this.attach();
  }

  setJoystick(config: JoystickConfig | null): void {
    this.joystick = config;
  }

  private attach(): void {
    const doc = document;
    doc.addEventListener('pointerdown', this.onPointerDown, { passive: false });
    doc.addEventListener('pointermove', this.onPointerMove, { passive: false });
    doc.addEventListener('pointerup', this.onPointerUp);
    doc.addEventListener('pointercancel', this.onPointerUp);
    doc.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  dispose(): void {
    const doc = document;
    doc.removeEventListener('pointerdown', this.onPointerDown);
    doc.removeEventListener('pointermove', this.onPointerMove);
    doc.removeEventListener('pointerup', this.onPointerUp);
    doc.removeEventListener('pointercancel', this.onPointerUp);
    doc.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
  }

  private inJoystick(x: number, y: number): boolean {
    if (!this.joystick) return false;
    const r = this.joystick.element.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }

  private onPointerDown = (e: PointerEvent): void => {
    let role: PointerState['role'];
    if (this.joystick && this.inJoystick(e.clientX, e.clientY)) {
      role = 'joystick';
    } else if (e.target === this.canvas) {
      role = 'camera';
    } else {
      role = 'ignore';
    }

    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, role });
    this.bus.emit('input:pointerdown', { id: e.pointerId, x: e.clientX, y: e.clientY });

    if (role === 'joystick') {
      this.updateJoystick(e.clientX, e.clientY);
    } else if (role === 'camera') {
      const cameraCount = this.cameraPointerCount();
      if (cameraCount === 1) {
        this.lookPointerId = e.pointerId;
      } else if (cameraCount === 2) {
        this.pinchLastDist = this.cameraPointerDistance();
      }
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;

    if (p.role === 'joystick') {
      this.updateJoystick(e.clientX, e.clientY);
    } else if (p.role === 'camera') {
      const cameraCount = this.cameraPointerCount();
      if (cameraCount >= 2) {
        const dist = this.cameraPointerDistance();
        // Spreading fingers (positive distance delta) zooms IN → negative radius delta.
        const delta = -(dist - this.pinchLastDist);
        this.pinchLastDist = dist;
        this.bus.emit('input:zoom', delta);
      } else if (this.lookPointerId === e.pointerId) {
        this.bus.emit('input:look', { dx, dy });
      }
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    if (p.role === 'joystick') {
      this.joystick?.onVisual?.(0, 0, false);
      this.bus.emit('input:move', { x: 0, y: 0, magnitude: 0 });
    }
    this.pointers.delete(e.pointerId);
    if (this.lookPointerId === e.pointerId) this.lookPointerId = null;
    // If we drop from 2 → 1 camera pointers, re-seat the look pointer.
    if (this.cameraPointerCount() === 1) {
      for (const [id, st] of this.pointers) if (st.role === 'camera') this.lookPointerId = id;
    }
    this.bus.emit('input:pointerup', { id: e.pointerId });
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.bus.emit('input:zoom', e.deltaY);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const k = e.key.toLowerCase();
    if (MOVE_KEYS.has(k)) {
      this.keys.add(k);
      this.emitKeyboardMove();
      if (k.startsWith('arrow')) e.preventDefault();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    const k = e.key.toLowerCase();
    if (MOVE_KEYS.has(k)) {
      this.keys.delete(k);
      this.emitKeyboardMove();
    }
  };

  private emitKeyboardMove(): void {
    let x = 0;
    let y = 0;
    if (this.keys.has('w') || this.keys.has('arrowup')) y += 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) y -= 1;
    if (this.keys.has('a') || this.keys.has('arrowleft')) x -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) x += 1;
    if (x !== 0 || y !== 0) {
      const m = Math.min(1, Math.hypot(x, y));
      this.bus.emit('input:move', { x: x / Math.max(1, Math.hypot(x, y)), y: y / Math.max(1, Math.hypot(x, y)), magnitude: m });
    } else {
      this.bus.emit('input:move', { x: 0, y: 0, magnitude: 0 });
    }
  }

  private updateJoystick(x: number, y: number): void {
    if (!this.joystick) return;
    const r = this.joystick.element.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const radius = this.joystick.radius;
    let ox = x - cx;
    let oy = y - cy;
    const len = Math.hypot(ox, oy);
    if (len > radius) {
      ox = (ox / len) * radius;
      oy = (oy / len) * radius;
    }
    this.joystick.onVisual?.(ox, oy, true);
    const nx = ox / radius;
    const ny = -oy / radius; // screen-down is negative forward
    const magnitude = Math.min(1, Math.hypot(nx, ny));
    this.bus.emit('input:move', { x: clamp(nx, -1, 1), y: clamp(ny, -1, 1), magnitude });
  }

  private cameraPointerCount(): number {
    let n = 0;
    for (const p of this.pointers.values()) if (p.role === 'camera') n++;
    return n;
  }

  private cameraPointerDistance(): number {
    const pts: PointerState[] = [];
    for (const p of this.pointers.values()) if (p.role === 'camera') pts.push(p);
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }
}

const MOVE_KEYS = new Set([
  'w',
  'a',
  's',
  'd',
  'arrowup',
  'arrowdown',
  'arrowleft',
  'arrowright',
]);
