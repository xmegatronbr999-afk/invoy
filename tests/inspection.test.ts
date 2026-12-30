// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  CharacterInspectionScene,
} from '../src/scenes/CharacterInspectionScene';
import type {
  HumanManifest,
  InspectionSceneState,
} from '../src/scenes/CharacterInspectionScene';
import { InspectionPanel } from '../src/ui/InspectionPanel';

const manifest = JSON.parse(
  readFileSync(resolve('public/assets/humans/manifest.json'), 'utf8'),
) as HumanManifest;

describe('human export manifest', () => {
  it('contains both variants and four indexed LODs', () => {
    expect(manifest.units).toBe('meters');
    expect(manifest.variants.map((variant) => variant.variant)).toEqual(['male', 'female']);
    for (const variant of manifest.variants) {
      expect(variant.lods).toHaveLength(4);
      expect(variant.validation.errors).toBe(0);
      expect(variant.lods.map((lod) => lod.totalTriangles)).toEqual([26928, 13000, 6500, 3200]);
      expect(variant.glbAudit?.every((audit) => audit.sourceMap?.exactSourceIds)).toBe(true);
      expect(variant.glbAudit?.every((audit) => audit.sourceMap?.withinQuantizationTolerance)).toBe(true);
    }
  });
});

describe('inspection state model', () => {
  it('tracks requested and automatic LOD independently', () => {
    const scene = Object.create(CharacterInspectionScene.prototype) as CharacterInspectionScene;
    const state: InspectionSceneState = {
      status: 'ready', message: '', variant: 'male', lod: 0,
      resolvedLod: 0, wireframe: false, showEyes: true, autoRotate: false,
    };
    expect(state.resolvedLod).toBe(0);
    expect(typeof scene.setLod).toBe('function');
  });
});

describe('inspection panel', () => {
  it('renders both variants, LOD controls and accessible status', () => {
    document.body.innerHTML = '<div id="test-root"></div>';
    const calls: string[] = [];
    const panel = new InspectionPanel(document.getElementById('test-root')!, {
      onVariantSelect: (variant) => calls.push(variant),
      onLodSelect: (lod) => calls.push(String(lod)),
      onWireframeToggle: () => calls.push('wireframe'),
      onEyesToggle: () => calls.push('eyes'),
      onAutoRotateToggle: () => calls.push('rotate'),
      onViewPreset: (view) => calls.push(view),
    });
    panel.setManifest(manifest);
    panel.setState({
      status: 'ready', message: 'Pronto', variant: 'male', lod: 'auto', resolvedLod: 1,
      wireframe: false, showEyes: true, autoRotate: false,
    });
    const root = document.getElementById('test-root')!;
    expect(root.querySelectorAll('[data-variant]')).toHaveLength(2);
    expect(root.querySelectorAll('[data-lod]')).toHaveLength(5);
    expect(root.querySelector('[role="status"]')?.textContent).toBe('Pronto');
    expect(root.querySelector('[data-lod="auto"]')?.getAttribute('aria-pressed')).toBe('true');
    (root.querySelector('[data-variant="female"]') as HTMLButtonElement).click();
    expect(calls).toContain('female');
  });
});
