import { useEffect, useRef } from 'react';
import { X, ArrowUpRight, CircleHelp, AlertCircle, LoaderCircle, Check } from 'lucide-react';

export function Brand({ small = false }) {
  return <div className={`brand ${small ? 'brand-small' : ''}`}><span className="brand-symbol"><i /><i /><i /><i /></span><span>свой круг<span className="brand-caption">ИГРА ДЛЯ СВОИХ</span></span></div>;
}
export function Button({ children, variant = 'primary', className = '', loading, ...props }) {
  return <button {...props} disabled={props.disabled || loading} className={`button button-${variant} ${className}`}>{loading && <LoaderCircle size={17} className="spin" />}{children}</button>;
}
export function Modal({ title, children, close, wide = false }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} className={`modal ${wide ? 'modal-wide' : ''}`} onCancel={close} onClick={e => { if (e.target === ref.current) close(); }} aria-labelledby="modal-title"><div className="modal-header"><h2 id="modal-title">{title}</h2><button className="icon-button" aria-label="Закрыть" onClick={close}><X size={21} /></button></div>{children}</dialog>;
}
export function ErrorMessage({ message }) { return message ? <div className="error-message" role="alert"><AlertCircle size={17} /><span>{message}</span></div> : null; }
export function Field({ label, hint, children }) { return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>; }
export function Badge({ children, accent = false }) { return <span className={`badge ${accent ? 'badge-accent' : ''}`}>{children}</span>; }
export function Help({ close }) {
  return <Modal title="Один вечер. Один круг." close={close} wide><p className="muted">Знакомая игра с темами и вопросами — на вашем компьютере.</p><div className="help-steps">
    <div><span>01</span><section><h3>Ведущий создаёт комнату</h3><p>Выберите готовый пакет или загрузите свой файл <b>.siq</b>. Ведущий видит правильные ответы и оценивает ответы игроков. Можно начать одному, чтобы освоиться.</p></section></div>
    <div><span>02</span><section><h3>Друзья подключаются через Radmin VPN</h3><p>Все входят в одну сеть Radmin VPN. Ведущий разрешает приложению доступ в брандмауэре Windows и отправляет друзьям ссылку из комнаты: <code>http://26.x.x.x:3000/?room=КОД</code>.</p><p>Ссылку можно открыть в браузере или ввести IP в поле «Подключиться». Сам Radmin VPN устанавливается отдельно.</p></section></div>
    <div><span>03</span><section><h3>Выбирайте, жмите, отвечайте</h3><p>Ведущий или игрок, чей ход, выбирает вопрос. Кнопки открывает первый готовый игрок кнопкой «Готов» либо ведущий — в зависимости от настройки комнаты. Первый нажавший <kbd>Пробел</kbd> получает право ответа: скажите ответ голосом или напишите в специальное поле. Ведущий нажимает «Верно» или «Неверно».</p><p>Не знаете ответ? Нажмите «Пас» или <kbd>P / З</kbd> — без штрафа. На этот вопрос отвечать уже нельзя. Когда желающих не останется, покажем ответ. Уже нажавший кнопку ответа ждёт оценки ведущего.</p><p>В меню «Оформление» доступны пять пресетов и «Своя палитра»: настройте основу, акцент и оттенок фона. Тема меняется только у вас. Ведущий может сразу отменить последнюю оценку.</p></section></div>
  </div><div className="info-box"><CircleHelp size={20} /><p>Голосового чата внутри нет — для разговоров подойдёт Discord или другой звонок. Текстовый чат уже есть. Сервер работает, пока открыто приложение ведущего. При закрытии комнаты и очки не сохраняются; загруженные пакеты остаются на компьютере.</p></div><div className="help-links"><a href="https://www.radmin-vpn.com/ru/" target="_blank" rel="noreferrer">Скачать Radmin VPN <ArrowUpRight size={15} /></a><a href="/packages/Хорошая-компания.siq" download>Скачать пробный SIQ <ArrowUpRight size={15} /></a></div><Button onClick={close} className="full-width"><Check size={17} /> Всё понятно</Button></Modal>;
}
