import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronRight, CircleHelp, Gamepad2, Layers3, LoaderCircle, LogOut, Palette, Plus, Radio, Volume2, VolumeX, Wifi, X } from 'lucide-react';
import { Home } from './components/Home.jsx';
import { Game, Lobby } from './components/Room.jsx';
import { Brand, Button, Help, Modal } from './components/UI.jsx';
import { api, socket } from './lib.js';
import { useTheme, THEMES } from './useTheme.js';
import ThemePicker from './components/ThemePicker.jsx';

function getSession() {
  try { const id = new URLSearchParams(location.search).get('room'); const saved = JSON.parse(localStorage.getItem(id ? `sk-seat:${id}` : 'sk-active') || 'null'); return saved?.token ? saved : null; } catch { return null; }
}
export default function App() {
  const [theme, setTheme, customTheme, setCustomTheme] = useTheme();
  const [appearance, setAppearance] = useState(false);
  const [tab, setTab] = useState('play'); const [packs, setPacks] = useState([]); const [info, setInfo] = useState(null);
  const [session, setSession] = useState(getSession); const [room, setRoom] = useState(null); const [connection, setConnection] = useState('connecting');
  const [showCreate, setShowCreate] = useState(false); const [showJoin, setShowJoin] = useState(() => !getSession() && (new URLSearchParams(location.search).has('room') || new URLSearchParams(location.search).has('join')));
  const [help, setHelp] = useState(false); const [leave, setLeave] = useState(false); const [uploading, setUploading] = useState(false); const [notice, setNotice] = useState(null);
  const [muted, setMuted] = useState(() => localStorage.getItem('sk-muted') !== 'false'); const soundRef = useRef(null); const previousBuzzer = useRef(null);
  const toast = useCallback((text, error = false) => setNotice({ text, error, id: Date.now() }), []);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(null), 6500); return () => clearTimeout(t); }, [notice]);
  const loadPacks = useCallback(() => api('/api/packages').then(setPacks).catch(e => toast(e.message, true)), [toast]);
  useEffect(() => { loadPacks(); api('/api/info').then(setInfo).catch(() => {}); }, [loadPacks]);
  function saveSession(data) { localStorage.setItem('sk-active', JSON.stringify(data)); localStorage.setItem(`sk-seat:${data.roomId}`, JSON.stringify(data)); history.replaceState({}, '', `/?room=${data.roomId}`); setShowCreate(false); setShowJoin(false); setSession(data); }
  useEffect(() => {
    if (!session) return;
    setConnection('connecting');
    function authenticate() {
      socket.timeout(8000).emit('authenticate', session, (err, response) => {
        if (err) setConnection('offline');
        else if (response?.error) { toast(response.error, true); localStorage.removeItem('sk-active'); localStorage.removeItem(`sk-seat:${session.roomId}`); setSession(null); setRoom(null); setShowJoin(true); }
        else setConnection('online');
      });
    }
    function state(data) { setRoom({ ...data, receivedAt: Date.now() }); setConnection('online'); }
    function revoked(message) { toast(message, true); setSession(null); setRoom(null); localStorage.removeItem('sk-active'); localStorage.removeItem(`sk-seat:${session.roomId}`); history.replaceState({}, '', '/'); }
    function disconnected() { setConnection('offline'); }
    socket.on('connect', authenticate); socket.on('state', state); socket.on('disconnect', disconnected); socket.on('connect_error', disconnected); socket.on('revoked', revoked);
    if (socket.connected) authenticate(); else socket.connect();
    return () => { socket.off('connect', authenticate); socket.off('state', state); socket.off('disconnect', disconnected); socket.off('connect_error', disconnected); socket.off('revoked', revoked); socket.disconnect(); };
  }, [session, toast]);
  useEffect(() => {
    const buzzer = room?.question?.buzzerId;
    if (buzzer && buzzer !== previousBuzzer.current && !muted && soundRef.current) {
      const context = soundRef.current; context.resume(); const osc = context.createOscillator(); const gain = context.createGain();
      osc.connect(gain); gain.connect(context.destination); osc.frequency.setValueAtTime(660, context.currentTime); osc.frequency.setValueAtTime(880, context.currentTime + .1); gain.gain.setValueAtTime(.1, context.currentTime); gain.gain.exponentialRampToValueAtTime(.001, context.currentTime + .3); osc.start(); osc.stop(context.currentTime + .3);
    }
    previousBuzzer.current = buzzer;
  }, [room?.question?.buzzerId, muted]);
  const act = useCallback((type, data = {}) => {
    if (!socket.connected) { toast('Нет связи с ведущим. Подождите переподключения.', true); return; }
    socket.timeout(8000).emit('action', { type, data }, (err, response) => { if (err || response?.error) toast(response?.error || 'Сервер не ответил. Проверьте соединение.', true); });
  }, [toast]);
  async function upload(file, target = session) {
    if (!file || !target) return;
    if (file.size > 200 * 1024 * 1024) { toast('Лимит пакета — 200 МБ.', true); return; }
    setUploading(true);
    try { const form = new FormData(); form.append('package', file); const pack = await api(`/api/rooms/${target.roomId}/upload`, { token: target.token, body: form }); await loadPacks(); toast(`Пакет «${pack.name}» готов: ${pack.questions} вопросов.`); }
    catch (e) { toast(e.message, true); } finally { setUploading(false); }
  }
  async function createRoom(data, file) { const s = await api('/api/rooms', { body: data }); saveSession({ ...s, name: data.hostName }); if (file) await upload(file, s); }
  async function joinRoom(id, data) {
    let saved; try { saved = JSON.parse(localStorage.getItem(`sk-seat:${id}`) || 'null'); } catch {}
    if (saved?.token && saved.name === data.name) { saveSession(saved); return; }
    const s = await api(`/api/rooms/${id}/join`, { body: data }); saveSession({ ...s, name: data.name });
  }
  async function selectPack(id) { try { await api(`/api/rooms/${session.roomId}/package`, { token: session.token, body: { packageId: id }, method: 'PUT' }); } catch (e) { toast(e.message, true); } }
  function exit() { socket.disconnect(); setRoom(null); setSession(null); setLeave(false); localStorage.removeItem('sk-active'); history.replaceState({}, '', '/'); setShowJoin(false); }
  function toggleSound() { if (muted && !soundRef.current) soundRef.current = new AudioContext(); setMuted(!muted); localStorage.setItem('sk-muted', String(!muted)); }
  const isRoom = !!session;
  return <div className="app-shell"><aside className="sidebar"><a href="/" className="brand-link" onClick={e => { e.preventDefault(); if (isRoom) setLeave(true); else setTab('play'); }}><Brand /></a><div className="sidebar-section-label">ВАША ИГРА</div><nav className="main-nav" aria-label="Главное меню"><button className={tab === 'play' || isRoom ? 'active' : ''} onClick={() => { if (!isRoom) setTab('play'); }}><Gamepad2 size={19} /><span>{isRoom ? 'Игровая комната' : 'Играть с друзьями'}</span>{isRoom ? <span className="nav-live" /> : <ChevronRight size={14} />}</button><button className={tab === 'packages' && !isRoom ? 'active' : ''} onClick={() => { if (isRoom) toast('Пакет можно выбрать в лобби. Чтобы открыть библиотеку, выйдите из комнаты.'); else setTab('packages'); }}><Layers3 size={19} /><span>Мои пакеты</span><span className="nav-count">{packs.length}</span></button><button onClick={() => setHelp(true)}><CircleHelp size={19} /><span>Как подключиться</span></button></nav><div className="sidebar-invite"><div className="sidebar-asterisk">✳</div><h3>Ближе, чем кажется.</h3><p>Любой город.<br />Ваши люди рядом.</p>{!isRoom && <button onClick={() => setShowCreate(true)}>Собрать друзей <ArrowRight size={14} /></button>}</div><div className="sidebar-bottom"><div className="local-badge"><Wifi size={17} /><span>Ваша локальная сеть<small>Без внешних серверов</small></span></div><div className="sidebar-version"><span>СВОЙ КРУГ</span><span>v1.3.0</span></div></div></aside><div className="main-shell"><header className="topbar"><div className="breadcrumbs"><span>Свой круг</span><ChevronRight size={13} /><b>{isRoom ? 'Комната' : tab === 'packages' ? 'Мои пакеты' : 'Главная'}</b></div><div className="topbar-right"><span className="network-label"><span className="status-dot" />{isRoom ? connection === 'online' ? 'Вы в сети' : 'Подключение…' : 'Локальная игра'}</span><button className="icon-button theme-toggle" aria-label="Оформление" title={`Оформление: ${theme === 'custom' ? 'Своя палитра' : THEMES.find(t => t.id === theme)?.label}`} onClick={() => setAppearance(true)}><Palette size={18} /></button><button className="icon-button" aria-label={muted ? 'Включить звук кнопки' : 'Выключить звук'} title={muted ? 'Включить звук кнопки' : 'Выключить звук'} onClick={toggleSound}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button><button className="help-top" onClick={() => setHelp(true)}><CircleHelp size={16} /><span>Помощь</span></button>{isRoom && <button className="icon-button" aria-label="Выйти из комнаты" title="Выйти из комнаты" onClick={() => setLeave(true)}><LogOut size={17} /></button>}</div></header><main className={`page-content ${isRoom ? 'room-page' : ''}`}>{isRoom ? room ? <>{connection === 'offline' && <div className="connection-banner" role="alert"><LoaderCircle size={17} className="spin" /><span>Связь с ведущим потеряна. Пробуем подключиться снова… Не закрывайте окно.</span></div>}{room.phase === 'lobby' ? <Lobby room={room} act={act} packs={packs} upload={upload} uploading={uploading} selectPack={selectPack} info={info} toast={toast} /> : <Game room={room} act={act} />}</> : <div className="loading-room"><LoaderCircle size={30} className="spin" /><h1>Ищем своих…</h1><p>{connection === 'offline' ? 'Сервер не отвечает. Проверьте адрес и подключение к Radmin VPN.' : 'Подключаемся к игровой комнате.'}</p><Button variant="secondary" onClick={exit}><ArrowLeft size={16} /> На главную</Button></div> : <Home packs={packs} tab={tab} onCreate={createRoom} onJoin={joinRoom} showCreate={showCreate} setShowCreate={setShowCreate} showJoin={showJoin} setShowJoin={setShowJoin} />}</main><footer className="app-footer"><span>Сделано для хорошей компании.</span><span>Играйте честно. Спорьте красиво.</span></footer></div>{appearance && <ThemePicker custom={customTheme} setCustom={setCustomTheme} theme={theme} setTheme={setTheme} close={() => setAppearance(false)} />}{help && <Help close={() => setHelp(false)} />}{leave && <Modal title="Выйти из комнаты?" close={() => setLeave(false)}><p className="muted">{room?.me.role === 'host' ? 'Игра встанет на паузу. Вы сможете вернуться по коду комнаты в этом же браузере. Не закрывайте приложение, чтобы сервер продолжал работать.' : 'Вы сможете вернуться по ссылке в этом же браузере.'}</p><div className="modal-actions"><Button variant="secondary" onClick={() => setLeave(false)}>Остаться</Button><Button onClick={exit}>Выйти</Button></div></Modal>}{notice && <div className={`toast ${notice.error ? 'toast-error' : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.error ? <CircleHelp size={18} /> : <Check size={18} />}<span>{notice.text}</span><button aria-label="Закрыть уведомление" onClick={() => setNotice(null)}><X size={17} /></button></div>}</div>;
}
