import { describe, expect, it, vi } from 'vitest';
import { ResourceManager } from '../src/resources/ResourceManager';

describe('ResourceManager', () => {
  it('loads a resource once and shares it across references', async () => {
    const rm = new ResourceManager();
    const loader = vi.fn(async () => ({ id: 42 }));
    const [a, b] = await Promise.all([rm.load('k', loader), rm.load('k', loader)]);
    expect(a).toBe(b);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(rm.size).toBe(1);
  });

  it('disposes only when the last reference is released', async () => {
    const rm = new ResourceManager();
    const dispose = vi.fn();
    await rm.load('k', async () => 'value', dispose);
    await rm.load('k', async () => 'value', dispose);
    rm.release('k');
    expect(dispose).not.toHaveBeenCalled();
    expect(rm.has('k')).toBe(true);
    rm.release('k');
    expect(dispose).toHaveBeenCalledOnce();
    expect(rm.has('k')).toBe(false);
  });

  it('does not crash when a disposer throws', async () => {
    const rm = new ResourceManager();
    await rm.load('k', async () => 1, () => { throw new Error('dispose'); });
    expect(() => rm.release('k')).not.toThrow();
    expect(rm.size).toBe(0);
  });

  it('releaseAll clears every key', async () => {
    const rm = new ResourceManager();
    await rm.load('a', async () => 1);
    await rm.load('b', async () => 2);
    rm.releaseAll();
    expect(rm.keys()).toEqual([]);
  });
});
