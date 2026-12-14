import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeColor, sanitizeCustomTheme, makeCustomPalette, contrastRatio, COLOR_SWATCHES } from '../src/customTheme.js';
test('custom theme accepts hex colors and rejects stored CSS/HTML payloads', () => {
  assert.equal(normalizeColor('#AbC'), '#aabbcc'); assert.equal(normalizeColor('#FF6600'), '#ff6600');
  for (const value of ['red', 'url(x)', '#GGGGGG', '<script>', '', null, 7]) assert.equal(normalizeColor(value), null);
  const value = sanitizeCustomTheme({ mode: 'unknown', accent: 'url(x)', tint: null });
  assert.equal(value.mode, 'dark'); assert.match(value.accent, /^#[0-9a-f]{6}$/); assert.match(value.tint, /^#[0-9a-f]{6}$/);
});
test('generated palettes keep body text, secondary text and accent labels readable for extreme colors', () => {
  for (const mode of ['dark', 'light']) for (const accent of [...COLOR_SWATCHES, '#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff']) for (const tint of ['#000000', '#ffffff', '#ff0000', '#0000ff', '#00ff00']) {
    const p = makeCustomPalette({ mode, accent, tint });
    for (const key of ['--t-bg', '--t-panel', '--t-sub-panel', '--t-input', '--t-hover', '--t-stage', '--t-sidebar', '--t-selected']) {
      for (const fg of ['--t-text', '--t-muted', '--t-accent']) assert.ok(contrastRatio(p[fg], p[key]) >= 4.5, `${mode} ${accent} ${tint} ${fg} on ${key}`);
    }
    assert.ok(contrastRatio(p['--t-accent-ink'], p['--t-accent']) >= 4.5);
  }
});
test('custom hues change the palette while retaining valid CSS values', () => {
  const a = makeCustomPalette({ accent: '#ff7700', tint: '#882244' }); const b = makeCustomPalette({ accent: '#00ccff', tint: '#224488' });
  assert.notDeepEqual(a, b); for (const color of Object.values(a)) assert.match(color, /^#[0-9a-f]{6}$/);
});
