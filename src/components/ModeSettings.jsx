import { Field } from './UI.jsx';
import { MODES } from '../modes.js';

export default function ModeSettings({ mode, setMode, count, setCount, waitForLoad, setWaitForLoad, buzzControl, setBuzzControl }) {
  return <section className="mode-settings">
    <Field label="Режим игры"><select value={mode} onChange={e => setMode(e.target.value)}>{Object.entries(MODES).map(([id, m]) => <option key={id} value={id}>{m.title}</option>)}</select></Field>
    <p>{MODES[mode].description}</p>
    {mode === 'blitz' && <Field label="Длина блица"><select value={count} onChange={e => setCount(Number(e.target.value))}>{[5, 10, 20].map(n => <option key={n} value={n}>{n} вопросов</option>)}</select></Field>}
    <Field label="Открытие кнопок"><select value={buzzControl} onChange={e => setBuzzControl(e.target.value)}><option value="players">Игроки — первый готовый</option><option value="host">Ведущий вручную</option></select></Field>
    <small>{buzzControl === 'players' ? 'Первый игрок нажимает «Готов», и кнопки открываются всем. Это не нажатие кнопки ответа.' : 'Ведущий читает вопрос и открывает кнопки вручную.'}</small>
    <label className="checkbox-field"><input type="checkbox" checked={waitForLoad} onChange={e => setWaitForLoad(e.target.checked)} /><span>Дождаться загрузки вопроса у игроков</span></label>
    <small>Ведущий увидит, кто получил вопрос и у кого не загрузилось медиа. При необходимости ожидание можно обойти вручную.</small>
  </section>;
}
