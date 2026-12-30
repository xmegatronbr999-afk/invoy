import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../src/core/EventBus';

describe('EventBus', () => {
  it('delivers typed payloads to subscribers', () => {
    const bus = new EventBus();
    const fn = vi.fn();
    bus.on('input:move', fn);
    const payload = { x: 0.5, y: -0.2, magnitude: 0.54 };
    bus.emit('input:move', payload);
    expect(fn).toHaveBeenCalledOnce();
    expect(fn).toHaveBeenCalledWith(payload);
  });

  it('supports once and unsubscribe', () => {
    const bus = new EventBus();
    const once = vi.fn();
    bus.once('input:zoom', once);
    bus.emit('input:zoom', 10);
    bus.emit('input:zoom', 20);
    expect(once).toHaveBeenCalledOnce();
    expect(once).toHaveBeenCalledWith(10);

    const off = bus.on('input:zoom', vi.fn());
    off();
  });

  it('isolates a throwing handler from other listeners', () => {
    const bus = new EventBus();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const good = vi.fn();
    bus.on('input:zoom', () => { throw new Error('boom'); });
    bus.on('input:zoom', good);
    expect(() => bus.emit('input:zoom', 1)).not.toThrow();
    expect(good).toHaveBeenCalledOnce();
    spy.mockRestore();
  });

  it('clear removes all listeners', () => {
    const bus = new EventBus();
    const fn = vi.fn();
    bus.on('input:look', fn);
    bus.clear();
    bus.emit('input:look', { dx: 1, dy: 1 });
    expect(fn).not.toHaveBeenCalled();
  });
});
