import { useState } from 'react';
import { Field } from './UI.jsx';
import { COLOR_SWATCHES, normalizeColor, makeCustomPalette } from '../customTheme.js';

function ColorField({ label, value, onChange }) {
  const [draft, setDraft] = useState(value);
  const [editing, setEditing] = useState(false);
  const shown = editing ? draft : value;
  const invalid = !normalizeColor(shown);
  return <div className="color-field"><label><span>{label}</span><input type="color" aria-label={`${label}: палитра`} value={value} onChange={e => onChange(e.target.value)} /></label><input aria-label={`${label}: HEX`} type="text" spellCheck={false} maxLength={7} value={shown} aria-invalid={invalid} onFocus={() => { setDraft(value); setEditing(true); }} onBlur={e => { const color = normalizeColor(e.currentTarget.value); setEditing(false); if (color) onChange(color); }} onChange={e => { setDraft(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(normalizeColor(e.target.value)); }} />{invalid && <small>Формат: #AABBCC или #ABC</small>}</div>;
}
export default function CustomThemeEditor({ custom, setCustom }) {
  const change = patch => setCustom(c => ({ ...c, ...patch }));
  const palette = makeCustomPalette(custom);
  return <section className="custom-theme-editor" aria-label="Настройка своей темы">
    <div className="panel-title"><h3>Ваша палитра</h3></div>
    <Field label="Основа своей темы"><select value={custom.mode} onChange={e => change({ mode: e.target.value })}><option value="dark">Тёмная</option><option value="light">Светлая</option></select></Field>
    <div className="color-swatches" aria-label="Быстрый выбор цвета">{COLOR_SWATCHES.map(color => <button key={color} type="button" aria-label={`Выбрать цвет ${color}`} aria-pressed={custom.accent === color} style={{ '--color-swatch': color }} onClick={() => change({ accent: color })} />)}</div>
    <div className="custom-color-fields"><ColorField label="Цвет акцента" value={custom.accent} onChange={accent => change({ accent })} /><ColorField label="Оттенок фона" value={custom.tint} onChange={tint => change({ tint })} /></div>
    <p>Предпросмотр уже применён. Для читаемости оттенки текста и кнопок подстраиваются: акцент <code>{palette['--t-accent']}</code>.</p>
  </section>;
}
