import { useEffect, useState } from 'react';
import { DEFAULT_CUSTOM_THEME, sanitizeCustomTheme, makeCustomPalette } from './customTheme.js';

export const THEMES = [
  { id: 'dark', label: 'Dark', description: 'Графит и холодный серый', background: '#101113', surface: '#24262b', accent: '#d8dee8' },
  { id: 'midnight', label: 'Midnight', description: 'Глубокий синий', background: '#0c1320', surface: '#1a2e4a', accent: '#9ecbff' },
  { id: 'amethyst', label: 'Amethyst', description: 'Тёмный фиолетовый', background: '#15111d', surface: '#352247', accent: '#d9b8ff' },
  { id: 'forest', label: 'Forest', description: 'Хвойный зелёный', background: '#101915', surface: '#1b3828', accent: '#d2ef8d' },
  { id: 'light', label: 'Светлая', description: 'Молочный и шалфей', background: '#f6f7f3', surface: '#e4ecd9', accent: '#426434' }
];
const validTheme = id => id === 'custom' || THEMES.some(theme => theme.id === id);
export function readCustomTheme() {
  try { return sanitizeCustomTheme(JSON.parse(localStorage.getItem('sk-custom-theme') || 'null')); }
  catch { return { ...DEFAULT_CUSTOM_THEME }; }
}

export function readTheme() {
  try {
    const saved = localStorage.getItem('sk-theme');
    if (validTheme(saved)) return saved;
  } catch { /* The system preference still works when storage is disabled. */ }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
export function applyTheme(theme, custom = readCustomTheme()) {
  const palette = makeCustomPalette(custom);
  for (const [name, color] of Object.entries(palette)) {
    if (theme === 'custom') document.documentElement.style.setProperty(name, color);
    else document.documentElement.style.removeProperty(name);
  }
  document.documentElement.dataset.theme = theme;
  if (theme === 'custom') document.documentElement.dataset.customMode = custom.mode;
  else delete document.documentElement.dataset.customMode;
  document.documentElement.style.colorScheme = theme === 'light' || (theme === 'custom' && custom.mode === 'light') ? 'light' : 'dark';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'custom' ? palette['--t-bg'] : THEMES.find(t => t.id === theme)?.background || '#101215');
}
export function useTheme() {
  const [theme, setTheme] = useState(readTheme);
  const [custom, setCustom] = useState(readCustomTheme);
  useEffect(() => {
    applyTheme(theme, custom);
    try { localStorage.setItem('sk-theme', theme); localStorage.setItem('sk-custom-theme', JSON.stringify(custom)); } catch { /* Theme remains available for this window. */ }
  }, [theme, custom]);
  useEffect(() => {
    const sync = event => {
      if (event.key === 'sk-theme' && validTheme(event.newValue)) setTheme(event.newValue);
      if (event.key === 'sk-custom-theme') setCustom(readCustomTheme());
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  return [theme, setTheme, custom, setCustom];
}
