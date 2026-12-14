export const DEFAULT_CUSTOM_THEME = { mode: 'dark', accent: '#b99cff', tint: '#596f92' };
export const COLOR_SWATCHES = ['#d8dee8', '#80bfff', '#a99aff', '#d997ff', '#ff91c7', '#ff8f85', '#ffaf68', '#f3d568', '#c3e780', '#72dba3', '#65d9ce', '#70d8ef'];

export function normalizeColor(value) {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(s)) return '#' + [...s.slice(1)].map(c => c + c).join('').toLowerCase();
  return null;
}
export function sanitizeCustomTheme(value) {
  return { mode: value?.mode === 'light' ? 'light' : 'dark', accent: normalizeColor(value?.accent) || DEFAULT_CUSTOM_THEME.accent, tint: normalizeColor(value?.tint) || DEFAULT_CUSTOM_THEME.tint };
}
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
function mix(color, base, amount) { return '#' + rgb(color).map((c, i) => Math.round(c * amount + rgb(base)[i] * (1 - amount)).toString(16).padStart(2, '0')).join(''); }
function luminance(hex) { return rgb(hex).map(c => { const n = c / 255; return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; }).reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0); }
export function contrastRatio(a, b) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
function readable(color, backgrounds, dark) {
  for (let i = 0; i <= 100; i++) {
    const candidate = mix(dark ? '#ffffff' : '#000000', color, i / 100);
    if (backgrounds.every(bg => contrastRatio(candidate, bg) >= 4.5)) return candidate;
  }
  return dark ? '#ffffff' : '#000000';
}
export function makeCustomPalette(value) {
  const { mode, accent, tint } = sanitizeCustomTheme(value); const dark = mode === 'dark';
  const blend = (a, b, n) => mix(tint, dark ? a : b, n);
  const p = {
    '--t-bg': blend('#0b0d12', '#fffefa', .07),
    '--t-panel': blend('#14181f', '#ffffff', .07),
    '--t-sub-panel': blend('#1d242e', '#f2f5ee', .10),
    '--t-input': blend('#0e131b', '#ffffff', .06),
    '--t-hover': blend('#28323f', '#e7ede2', .12),
    '--t-stage': blend('#1b2736', '#edf2e8', .14),
    '--t-sidebar': blend('#080d15', '#eef3e9', .06),
    '--t-selected': blend('#303e50', '#dce6d2', .12),
    '--t-border': blend('#46566b', '#b5c3ae', .15),
    '--t-strong-border': blend('#6a7c91', '#7b8c72', .16)
  };
  const backgrounds = ['--t-bg', '--t-panel', '--t-sub-panel', '--t-input', '--t-hover', '--t-stage', '--t-sidebar', '--t-selected'].map(k => p[k]);
  p['--t-text'] = readable(dark ? '#eef2f8' : '#172334', backgrounds, dark);
  p['--t-muted'] = readable(dark ? '#bdcbdc' : '#4b5b6c', backgrounds, dark);
  p['--t-accent'] = readable(accent, backgrounds, dark);
  p['--t-accent-ink'] = contrastRatio('#000000', p['--t-accent']) >= contrastRatio('#ffffff', p['--t-accent']) ? '#000000' : '#ffffff';
  return p;
}
