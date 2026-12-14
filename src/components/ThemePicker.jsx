import { Check, Moon, Sun } from 'lucide-react';
import { Button, Modal } from './UI.jsx';
import { THEMES } from '../useTheme.js';
import { makeCustomPalette } from '../customTheme.js';
import CustomThemeEditor from './CustomThemeEditor.jsx';

export default function ThemePicker({ theme, setTheme, custom, setCustom, close }) {
  const palette = makeCustomPalette(custom);
  const options = [...THEMES, { id: 'custom', label: 'Своя палитра', description: 'Настройте цвета под себя', background: palette['--t-bg'], surface: palette['--t-stage'], accent: palette['--t-accent'] }];
  return <Modal title="Оформление" close={close}>
    <p className="muted">Пять готовых пресетов или ваша собственная палитра.</p>
    <fieldset className="theme-grid">
      <legend className="visually-hidden">Цветовая тема</legend>
      {options.map(t => <label key={t.id} className={`theme-option ${theme === t.id ? 'theme-selected' : ''}`}>
        <input type="radio" name="appearance" aria-label={t.label} value={t.id} checked={theme === t.id} onChange={() => setTheme(t.id)} />
        <span className="theme-thumbnail" aria-hidden="true" style={{ '--swatch-bg': t.background, '--swatch-panel': t.surface, '--swatch-accent': t.accent }}>
          <span className="swatch-sidebar" /><span className="swatch-window"><i /><span><b /><b /><b /></span></span>
          {t.id === 'light' || (t.id === 'custom' && custom.mode === 'light') ? <Sun size={15} /> : <Moon size={15} />}
        </span>
        <span className="theme-option-copy"><strong>{t.label}</strong><small>{t.description}</small></span>
        {theme === t.id && <Check size={16} className="theme-check" aria-hidden="true" />}
      </label>)}
    </fieldset>
    {theme === 'custom' && <CustomThemeEditor custom={custom} setCustom={setCustom} />}
    <p className="theme-personal-note">Меняется только у вас. Выбор сохраняется после перезапуска.</p>
    <Button className="full-width" onClick={close}><Check size={17} /> Готово</Button>
  </Modal>;
}
