import type { Capabilities, QualityProfile } from '../device/types';
import type { DiagnosticReport } from '../diagnostics/SelfTest';
import type { PerfMetrics } from '../perf/PerformanceMonitor';

/** Normalized vector in [-1, 1] for movement / joystick input. */
export interface InputVector {
  x: number;
  y: number;
  magnitude: number;
}

/** Per-frame accumulated input consumed by the active scene. */
export interface FrameInput {
  /** Continuous move vector (joystick / keyboard). Persists while held. */
  move: InputVector;
  /** Accumulated camera look delta for this frame (radians-ish, in px). */
  look: { dx: number; dy: number };
  /** Accumulated zoom delta for this frame. */
  zoom: number;
}

/** Typed event map for the engine-wide EventBus. */
export interface CoreEvents {
  'capabilities:ready': Capabilities;
  'quality:change': { profile: QualityProfile; tier: string; auto: boolean };
  'perf:sample': PerfMetrics;
  'input:move': InputVector;
  'input:look': { dx: number; dy: number };
  'input:zoom': number;
  'input:pointerdown': { id: number; x: number; y: number };
  'input:pointerup': { id: number };
  'input:pinch': { distance: number; delta: number };
  'scene:loaded': string;
  'diagnostics:ready': DiagnosticReport;
  'engine:error': { message: string; error?: unknown };
}

export type EventName = keyof CoreEvents;
